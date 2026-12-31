using Microsoft.AspNetCore.Http.Features;

namespace JobHot.Api.Infrastructure;

/// <summary>
/// Reading multipart uploads (API-06). The form is read by hand (no <c>IFormFile</c> parameter) because these routes are protected against cross-site
/// requests by the session cookie guard and the origin gate (SEC-10), not by ASP.NET's antiforgery token.
/// </summary>
public static class Uploads
{
    /// <summary>Whole-request limits. A file has its own, smaller cap (<c>Input.MaxCvBytes</c>, <c>MaxAvatarBytes</c>); the rest is room for the multipart envelope. The proxy repeats these.</summary>
    public const long CvRequestBytes = 6 * 1024 * 1024;

    public const long AvatarRequestBytes = 3 * 1024 * 1024;

    public static bool IsMultipart(HttpRequest request) =>
        request.ContentType?.StartsWith("multipart/form-data", StringComparison.OrdinalIgnoreCase) == true;

    /// <summary>
    /// The parsed form, or <c>null</c> when the body is not a readable multipart form. Files stay in memory (the request is capped at <paramref name="limit"/>),
    /// so nothing is written to the container's disk before it has been checked. A body over the limit is a 413 from the exception handler.
    /// </summary>
    public static async Task<IFormCollection?> ReadFormAsync(HttpRequest request, long limit, CancellationToken ct)
    {
        if (!IsMultipart(request)) return null;

        request.HttpContext.Features.Set<IFormFeature>(new FormFeature(request, new FormOptions
        {
            MemoryBufferThreshold = (int)limit,
            MultipartBodyLengthLimit = limit,
            ValueCountLimit = 32,
            ValueLengthLimit = 16 * 1024,
        }));

        try
        {
            return NfcInput.Form(await request.ReadFormAsync(ct)); // NEW-124
        }
        catch (InvalidDataException)
        {
            return null; // a broken envelope, or more or larger fields than the limits above
        }
        catch (IOException exception) when (exception is not BadHttpRequestException)
        {
            return null; // the body ended before the closing boundary
        }
    }

    public static async Task<byte[]> ReadAllAsync(IFormFile file, CancellationToken ct)
    {
        var content = new byte[file.Length];
        await using var stream = file.OpenReadStream();
        await stream.ReadExactlyAsync(content, ct);
        return content;
    }
}
