using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using JobHot.Application.Billing;
using Microsoft.Extensions.Options;

namespace JobHot.Infrastructure.Billing;

/// <summary>
/// Settings of the card-payment provider (section <c>Billing</c>). All three values are needed; with any of them missing billing is off and no purchase starts.
/// Secrets never go in the repository: set them in the environment (<c>Billing__SecretKey</c> ...) or as a file secret (<c>/run/secrets</c>).
/// </summary>
public sealed class BillingOptions
{
    public const string Section = "Billing";

    /// <summary>Stripe secret key (<c>sk_test_…</c> first).</summary>
    public string? SecretKey { get; init; }

    /// <summary>The signing secret of the webhook endpoint (<c>whsec_…</c>).</summary>
    public string? WebhookSecret { get; init; }

    /// <summary>The public address of the site, scheme included and no trailing slash: where Stripe sends the buyer back.</summary>
    public string? PublicOrigin { get; init; }

    public bool Configured => !string.IsNullOrWhiteSpace(SecretKey) && !string.IsNullOrWhiteSpace(WebhookSecret) && Uri.TryCreate(PublicOrigin, UriKind.Absolute, out var origin) && origin.Scheme is "https" or "http";
}

/// <summary>Stripe Checkout over its REST API. No SDK: three calls and a signature check are all billing needs, and a package would be one more thing to audit.</summary>
internal sealed class StripeGateway(HttpClient http, IOptions<BillingOptions> options) : IPaymentGateway
{
    private readonly BillingOptions _options = options.Value;

    public bool Enabled => _options.Configured;

    private HttpRequestMessage Request(HttpMethod method, string path)
    {
        var request = new HttpRequestMessage(method, new Uri(new Uri("https://api.stripe.com/"), path));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.SecretKey);
        return request;
    }

    public async Task<CheckoutSession> CreateCheckoutAsync(NewCheckout checkout, CancellationToken ct)
    {
        var origin = _options.PublicOrigin!.TrimEnd('/');
        using var request = Request(HttpMethod.Post, "v1/checkout/sessions");
        request.Headers.Add("Idempotency-Key", checkout.OrderId);
        request.Content = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["mode"] = "payment",
            ["payment_method_types[0]"] = "card",
            ["metadata[order]"] = checkout.OrderId,
            ["line_items[0][quantity]"] = "1",
            ["line_items[0][price_data][currency]"] = "vnd",
            ["line_items[0][price_data][unit_amount]"] = checkout.Amount.ToString(System.Globalization.CultureInfo.InvariantCulture),
            ["line_items[0][price_data][product_data][name]"] = checkout.ProductName,
            ["success_url"] = $"{origin}/employer?billing=return",
            ["cancel_url"] = $"{origin}/employer?billing=cancel",
        });

        return await Send(request, ct) ?? throw new InvalidOperationException("Stripe returned an empty answer.");
    }

    public async Task<CheckoutSession?> GetCheckoutAsync(string sessionId, CancellationToken ct)
    {
        using var request = Request(HttpMethod.Get, $"v1/checkout/sessions/{Uri.EscapeDataString(sessionId)}");
        return await Send(request, ct, allowNotFound: true);
    }

    public async Task ExpireCheckoutAsync(string sessionId, CancellationToken ct)
    {
        using var request = Request(HttpMethod.Post, $"v1/checkout/sessions/{Uri.EscapeDataString(sessionId)}/expire");
        request.Content = new FormUrlEncodedContent(new Dictionary<string, string>());
        await Send(request, ct);
    }

    public bool VerifyWebhook(string payload, string? signatureHeader, DateTimeOffset now) =>
        Enabled && StripeWebhook.Verify(payload, signatureHeader, _options.WebhookSecret!, now);

    private async Task<CheckoutSession?> Send(HttpRequestMessage request, CancellationToken ct, bool allowNotFound = false)
    {
        using var response = await http.SendAsync(request, ct);
        if (allowNotFound && response.StatusCode == HttpStatusCode.NotFound) return null;
        // The body can echo request data; it is deliberately not put in the exception message.
        if (!response.IsSuccessStatusCode) throw new HttpRequestException($"Stripe answered {(int)response.StatusCode}.", null, response.StatusCode);

        using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        var root = document.RootElement;
        string? Text(string name) => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

        return new CheckoutSession(Text("id") ?? "", Text("status") ?? "", Text("url"));
    }
}
