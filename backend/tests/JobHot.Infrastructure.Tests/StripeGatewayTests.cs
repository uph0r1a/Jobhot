using System.Net;
using System.Text;
using JobHot.Application.Billing;
using JobHot.Infrastructure.Billing;
using Microsoft.Extensions.Options;

namespace JobHot.Infrastructure.Tests;

/// <summary>FEAT-20: what is sent to Stripe and how its answers are read, against a fake HTTP handler. No network.</summary>
public sealed class StripeGatewayTests
{
    private static readonly BillingOptions Configured = new() { SecretKey = "sk_test_unit", WebhookSecret = "whsec_unit", PublicOrigin = "https://jobhot.example/" };

    private static (StripeGateway Gateway, Handler Handler) Build(HttpStatusCode status = HttpStatusCode.OK, string body = """{"id":"cs_1","status":"open","url":"https://checkout.example/cs_1"}""")
    {
        var handler = new Handler(status, body);
        return (new StripeGateway(new HttpClient(handler), Options.Create(Configured)), handler);
    }

    [Fact]
    public async Task A_checkout_is_a_card_payment_in_dong_with_the_order_as_metadata_and_idempotency_key()
    {
        var (gateway, handler) = Build();

        var session = await gateway.CreateCheckoutAsync(new NewCheckout("order-1", "JobHot Pro", 499_000), CancellationToken.None);

        Assert.Equal(new CheckoutSession("cs_1", "open", "https://checkout.example/cs_1"), session);
        Assert.Equal("POST https://api.stripe.com/v1/checkout/sessions", handler.Request);
        Assert.Equal("Bearer sk_test_unit", handler.Authorization);
        Assert.Equal("order-1", handler.IdempotencyKey);
        var form = Uri.UnescapeDataString(handler.Body.Replace('+', ' '));
        Assert.Contains("metadata[order]=order-1", form, StringComparison.Ordinal);
        Assert.Contains("line_items[0][price_data][currency]=vnd", form, StringComparison.Ordinal);
        Assert.Contains("line_items[0][price_data][unit_amount]=499000", form, StringComparison.Ordinal);
        Assert.Contains("success_url=https://jobhot.example/employer?billing=return", form, StringComparison.Ordinal);
    }

    [Fact]
    public async Task An_unknown_session_is_null_and_a_provider_error_does_not_carry_the_response_body()
    {
        var (missing, _) = Build(HttpStatusCode.NotFound, "{}");
        Assert.Null(await missing.GetCheckoutAsync("cs_none", CancellationToken.None));

        var (failing, _) = Build(HttpStatusCode.BadRequest, """{"error":{"message":"buyer@example.com"}}""");
        var error = await Assert.ThrowsAsync<HttpRequestException>(() => failing.GetCheckoutAsync("cs_1", CancellationToken.None));
        Assert.DoesNotContain("buyer@example.com", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(null, "whsec_unit", "https://jobhot.example")]
    [InlineData("sk_test_unit", null, "https://jobhot.example")]
    [InlineData("sk_test_unit", "whsec_unit", "jobhot.example")]
    public void Billing_is_off_unless_all_three_settings_are_usable(string? key, string? secret, string origin)
    {
        var options = new BillingOptions { SecretKey = key, WebhookSecret = secret, PublicOrigin = origin };

        Assert.False(new StripeGateway(new HttpClient(), Options.Create(options)).Enabled);
    }

    private sealed class Handler(HttpStatusCode status, string body) : HttpMessageHandler
    {
        public string Request { get; private set; } = "";
        public string Authorization { get; private set; } = "";
        public string? IdempotencyKey { get; private set; }
        public string Body { get; private set; } = "";

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Request = $"{request.Method} {request.RequestUri}";
            Authorization = request.Headers.Authorization?.ToString() ?? "";
            IdempotencyKey = request.Headers.TryGetValues("Idempotency-Key", out var keys) ? keys.Single() : null;
            Body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
            return new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }
}
