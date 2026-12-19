using System.Text.RegularExpressions;

namespace JobHot.Api.ErrorTracking;

/// <summary>
/// What an event may say about the world (DEP-22). Exception messages, log messages and browser errors can carry whatever was in the request: an e-mail address, a
/// reset code, a token, a phone number, a query string. Everything that leaves the server passes through here; the tracker is a third party (the privacy text names it, NEW-146).
/// Scrubbing is a net, not a promise: the events carry no request, user, header, cookie or body at all, so there is little left for it to catch.
/// </summary>
public static partial class ErrorScrubber
{
    [GeneratedRegex(@"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")] private static partial Regex Email();
    [GeneratedRegex(@"eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]*")] private static partial Regex Jwt();
    [GeneratedRegex(@"(?=[A-Za-z0-9+/_=\-]*\d)[A-Za-z0-9+/_=\-]{24,}")] private static partial Regex LongToken();
    [GeneratedRegex(@"\b\d{1,3}(?:\.\d{1,3}){3}\b")] private static partial Regex Ipv4();
    [GeneratedRegex(@"\d{6,}")] private static partial Regex LongNumber();
    [GeneratedRegex(@"\?[^\s""'<>]*")] private static partial Regex QueryString();
    [GeneratedRegex(@"\s+")] private static partial Regex Whitespace();
    [GeneratedRegex(@"^(?:\d+|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|[0-9a-fA-F]{16,})$")] private static partial Regex IdSegment();

    /// <summary>Free text: addresses, tokens, long numbers, IPs and query strings are replaced, whitespace collapsed, the length capped.</summary>
    public static string Message(string? text, int max = 300)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        var s = QueryString().Replace(text, "?[query]");
        s = Email().Replace(s, "[email]");
        s = Jwt().Replace(s, "[token]");
        s = LongToken().Replace(s, "[token]");
        s = Ipv4().Replace(s, "[ip]");
        s = LongNumber().Replace(s, "[number]");
        s = Whitespace().Replace(s, " ").Trim();
        return Cut(s, max);
    }

    /// <summary>A page or API path: no origin, query or fragment, and numeric, GUID and long hex segments become <c>{id}</c> (so /jobs/12 and /jobs/13 are one page).</summary>
    public static string Path(string? value, int max = 200)
    {
        if (string.IsNullOrWhiteSpace(value)) return "";
        var s = value.Trim();
        if (s.Contains("://") && Uri.TryCreate(s, UriKind.Absolute, out var uri)) s = uri.AbsolutePath;
        var cut = s.IndexOfAny(['?', '#']);
        if (cut >= 0) s = s[..cut];
        s = string.Join('/', s.Split('/').Select(seg => IdSegment().IsMatch(seg) ? "{id}" : seg));
        return Cut(s, max);
    }

    /// <summary>The last part of a file path or URL, without origin, directories or query: <c>https://x.test/assets/index-abc123.js?v=1</c> becomes <c>index-abc123.js</c>.</summary>
    public static string FileName(string? value, int max = 120)
    {
        if (string.IsNullOrWhiteSpace(value)) return "";
        var s = value.Trim();
        var cut = s.IndexOfAny(['?', '#']);
        if (cut >= 0) s = s[..cut];
        s = s[(s.LastIndexOfAny(['/', '\\']) + 1)..];
        return Cut(s, max);
    }

    private static string Cut(string s, int max) => s.Length <= max ? s : s[..(max - 1)] + "…";
}
