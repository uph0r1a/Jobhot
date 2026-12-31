using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Primitives;

namespace JobHot.Api.Infrastructure;

/// <summary>
/// NEW-124: Vietnamese arrives precomposed (NFC) or decomposed (NFD, from some Apple keyboards, PDFs and input tools). Every incoming string is
/// made NFC here, before any endpoint sees it, so what is stored, searched and compared is one form. Secrets are left exactly as sent: changing
/// a password's bytes would lock out an account that was created with them.
/// </summary>
public static partial class NfcInput
{
    private const int MaxJsonBytes = 1024 * 1024;
    private static readonly JsonSerializerOptions Unescaped = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    [GeneratedRegex("password|token|secret|otp|code$|^auth$|p256dh|endpoint|credential|signature", RegexOptions.IgnoreCase)]
    private static partial Regex SecretName();

    public static bool IsSecret(string name) => SecretName().IsMatch(name);

    public static string Normalize(string value)
    {
        try
        {
            return value.IsNormalized(NormalizationForm.FormC) ? value : value.Normalize(NormalizationForm.FormC);
        }
        catch (ArgumentException)
        {
            return value; // not valid Unicode: validation decides what to do with it
        }
    }

    private static StringValues Normalize(string name, StringValues values) =>
        IsSecret(name) ? values : new StringValues(values.Select(v => v is null ? v : Normalize(v)).ToArray());

    /// <summary>A multipart form with its text fields in NFC; files are untouched.</summary>
    public static IFormCollection Form(IFormCollection form) =>
        new FormCollection(form.ToDictionary(field => field.Key, field => Normalize(field.Key, field.Value), StringComparer.OrdinalIgnoreCase), form.Files);

    /// <summary>The JSON with every string value in NFC, or null when nothing needs to change (or it is not JSON: the endpoint refuses it).</summary>
    public static byte[]? Json(ReadOnlySpan<byte> body)
    {
        try
        {
            var root = JsonNode.Parse(body);
            return root is not null && Walk(root) ? Encoding.UTF8.GetBytes(root.ToJsonString(Unescaped)) : null;
        }
        catch (Exception exception) when (exception is JsonException or ArgumentException or InvalidOperationException)
        {
            return null;
        }
    }

    private static bool Walk(JsonNode node)
    {
        var changed = false;
        switch (node)
        {
            case JsonObject item:
                foreach (var (name, child) in item.ToList())
                {
                    if (child is null || IsSecret(name)) continue;
                    if (Text(child) is { } text) { item[name] = text; changed = true; }
                    else changed |= Walk(child);
                }
                break;
            case JsonArray list:
                for (var i = 0; i < list.Count; i++)
                {
                    if (list[i] is not { } child) continue;
                    if (Text(child) is { } text) { list[i] = text; changed = true; }
                    else changed |= Walk(child);
                }
                break;
        }
        return changed;
    }

    /// <summary>The new value of a string node that was not NFC.</summary>
    private static string? Text(JsonNode node) =>
        node is JsonValue value && value.TryGetValue<string>(out var text) && Normalize(text) is var clean && !ReferenceEquals(clean, text) ? clean : null;

    public static IApplicationBuilder UseNfcInput(this IApplicationBuilder app) => app.Use(async (context, next) =>
    {
        await ApplyAsync(context);
        await next(context);
    });

    public static async Task ApplyAsync(HttpContext context)
    {
        var request = context.Request;
        if (request.QueryString.HasValue)
        {
            var query = QueryHelpers.ParseQuery(request.QueryString.Value);
            var clean = query.ToDictionary(pair => pair.Key, pair => Normalize(pair.Key, pair.Value));
            if (clean.Any(pair => !pair.Value.SequenceEqual(query[pair.Key])))
                request.QueryString = QueryString.Create(clean);
        }

        // A signed webhook must reach its endpoint byte for byte.
        if (!request.HasJsonContentType() || request.Path.Value?.Contains("webhook", StringComparison.OrdinalIgnoreCase) == true ||
            request.ContentLength is > MaxJsonBytes) return;

        request.EnableBuffering(MaxJsonBytes);
        using var buffer = new MemoryStream();
        var chunk = new byte[16 * 1024];
        int read;
        while (buffer.Length <= MaxJsonBytes && (read = await request.Body.ReadAsync(chunk, context.RequestAborted)) > 0)
            buffer.Write(chunk, 0, read);
        request.Body.Position = 0;
        if (buffer.Length > MaxJsonBytes || Json(buffer.ToArray()) is not { } rewritten) return;

        context.Response.RegisterForDispose(request.Body);
        request.Body = new MemoryStream(rewritten, writable: false);
        request.ContentLength = rewritten.Length;
    }
}
