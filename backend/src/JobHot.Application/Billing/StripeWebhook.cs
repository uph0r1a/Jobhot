using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace JobHot.Application.Billing;

/// <summary>
/// Stripe's webhook signature scheme and the one event shape billing cares about. Pure functions, so the replay window and the comparison are unit-tested without Stripe.
/// The header looks like <c>t=1700000000,v1=hex,v1=hex</c>; the signed text is <c>"{t}.{rawBody}"</c> under HMAC-SHA256 with the endpoint's signing secret.
/// </summary>
public static class StripeWebhook
{
    public static readonly TimeSpan Tolerance = TimeSpan.FromMinutes(5);

    public static bool Verify(string payload, string? header, string secret, DateTimeOffset now, TimeSpan? tolerance = null)
    {
        if (string.IsNullOrEmpty(header) || string.IsNullOrEmpty(secret)) return false;

        long? timestamp = null;
        var signatures = new List<byte[]>();
        foreach (var part in header.Split(','))
        {
            var pair = part.Split('=', 2);
            if (pair.Length != 2) continue;
            var key = pair[0].Trim();
            var value = pair[1].Trim();
            if (key == "t" && long.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var seconds)) timestamp = seconds;
            else if (key == "v1" && value.Length == 64 && TryHex(value, out var bytes)) signatures.Add(bytes);
        }

        if (timestamp is not { } t || signatures.Count == 0) return false;

        var signedAt = DateTimeOffset.FromUnixTimeSeconds(t);
        if ((now - signedAt).Duration() > (tolerance ?? Tolerance)) return false;

        var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes($"{t}.{payload}"));
        return signatures.Any(candidate => CryptographicOperations.FixedTimeEquals(candidate, expected));
    }

    /// <summary>The signature header Stripe would send for this payload; the test helper and the local-development tool use it.</summary>
    public static string Sign(string payload, string secret, DateTimeOffset at)
    {
        var t = at.ToUnixTimeSeconds();
        var mac = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes($"{t}.{payload}"));
        return $"t={t},v1={Convert.ToHexString(mac).ToLowerInvariant()}";
    }

    /// <summary>
    /// The paid checkout inside a <c>checkout.session.completed</c> or <c>checkout.session.async_payment_succeeded</c> event, or null for any other event
    /// (the endpoint then answers 200 so Stripe stops retrying). Throws <see cref="JsonException"/> for a body that is not an event.
    /// </summary>
    public static CheckoutPayment? ParseCheckoutPayment(string payload)
    {
        using var document = JsonDocument.Parse(payload);
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object) throw new JsonException("The event is not an object.");

        var type = Text(root, "type");
        if (type is not ("checkout.session.completed" or "checkout.session.async_payment_succeeded")) return null;
        if (!root.TryGetProperty("data", out var data) || !data.TryGetProperty("object", out var session) || session.ValueKind != JsonValueKind.Object) throw new JsonException("The event has no session.");

        string? order = null;
        if (session.TryGetProperty("metadata", out var metadata) && metadata.ValueKind == JsonValueKind.Object) order = Text(metadata, "order");

        var amount = session.TryGetProperty("amount_total", out var total) && total.ValueKind == JsonValueKind.Number && total.TryGetInt64(out var value) ? value : -1;
        return new CheckoutPayment(Text(session, "id") ?? "", Text(session, "payment_status") ?? "", Text(session, "mode") ?? "", amount, Text(session, "currency") ?? "", order);
    }

    private static string? Text(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static bool TryHex(string value, out byte[] bytes)
    {
        try
        {
            bytes = Convert.FromHexString(value);
            return true;
        }
        catch (FormatException)
        {
            bytes = [];
            return false;
        }
    }
}
