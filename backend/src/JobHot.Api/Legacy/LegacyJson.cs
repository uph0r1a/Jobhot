using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace JobHot.Api.Legacy;

/// <summary>The PHP envelope: <c>{ success, message, data }</c>, property names left exactly as written.</summary>
public static class LegacyJson
{
    private static readonly JsonSerializerOptions Options = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, // keep Vietnamese readable, like JSON_UNESCAPED_UNICODE
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        PropertyNamingPolicy = null,
    };

    public static Task WriteAsync(HttpResponse response, bool success, string message, object data, CancellationToken ct)
    {
        response.ContentType = "application/json; charset=utf-8";
        return JsonSerializer.SerializeAsync(response.Body, new LegacyEnvelope(success, message, data), Options, ct);
    }

    private sealed record LegacyEnvelope(
        [property: JsonPropertyName("success")] bool Success,
        [property: JsonPropertyName("message")] string Message,
        [property: JsonPropertyName("data")] object Data);
}

public sealed class LegacyResult(int status, bool success, string message, object? data = null) : IResult
{
    public Task ExecuteAsync(HttpContext httpContext)
    {
        httpContext.Response.StatusCode = status;
        return LegacyJson.WriteAsync(httpContext.Response, success, message, data ?? Array.Empty<object>(), httpContext.RequestAborted);
    }
}
