namespace JobHot.Api.ErrorTracking;

/// <summary>A parsed DSN: the public key and the envelope address of the project (the same for Sentry and GlitchTip).</summary>
public sealed record SentryDsn(string PublicKey, Uri EnvelopeUri)
{
    /// <summary>
    /// <c>https://key@host[:port][/prefix]/projectid</c>. https only (http is accepted for localhost, to try it against a local GlitchTip). A secret key after a
    /// colon (the old DSN form) is ignored: the public key is all the envelope endpoint needs. <paramref name="problem"/> never repeats the value.
    /// </summary>
    public static bool TryParse(string? value, out SentryDsn? dsn, out string? problem)
    {
        dsn = null;
        problem = null;
        if (string.IsNullOrWhiteSpace(value)) { problem = "is empty"; return false; }
        if (!Uri.TryCreate(value.Trim(), UriKind.Absolute, out var uri)) { problem = "is not a URL"; return false; }

        var local = uri.IsLoopback;
        if (uri.Scheme != Uri.UriSchemeHttps && !(local && uri.Scheme == Uri.UriSchemeHttp)) { problem = "must be an https:// address"; return false; }

        var key = uri.UserInfo.Split(':')[0];
        if (key.Length == 0) { problem = "has no public key before the @"; return false; }

        var segments = uri.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (segments.Length == 0 || !segments[^1].All(char.IsAsciiDigit)) { problem = "does not end in a numeric project id"; return false; }

        var prefix = string.Concat(segments[..^1].Select(s => "/" + s));
        var envelope = new UriBuilder(uri.Scheme, uri.Host, uri.IsDefaultPort ? -1 : uri.Port, $"{prefix}/api/{segments[^1]}/envelope/").Uri;
        dsn = new SentryDsn(key, envelope);
        return true;
    }
}
