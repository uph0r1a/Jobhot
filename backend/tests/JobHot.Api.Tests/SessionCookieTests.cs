using JobHot.Api.Infrastructure;
using Microsoft.AspNetCore.Http;

namespace JobHot.Api.Tests;

/// <summary>SEC-10 / NEW-136: the session cookie's attributes and the CSRF guard that protects it. Written without a .NET SDK to run them (see TEST.md).</summary>
public class SessionCookieTests
{
    private static DefaultHttpContext Context(string method = "POST", bool https = true, string? cookie = null, string? authorization = null, string? client = null)
    {
        var context = new DefaultHttpContext();
        context.Request.Method = method;
        context.Request.Scheme = https ? "https" : "http";
        context.Request.Host = new HostString("api.example.com");
        context.Response.Body = new MemoryStream();
        if (cookie is not null) context.Request.Headers.Cookie = cookie;
        if (authorization is not null) context.Request.Headers.Authorization = authorization;
        if (client is not null) context.Request.Headers[SessionCookie.ClientHeader] = client;
        return context;
    }

    private static async Task<int> RunGuardAsync(DefaultHttpContext context)
    {
        var reached = false;
        await new CsrfGuard(_ => { reached = true; return Task.CompletedTask; }).InvokeAsync(context);
        return reached ? 200 : context.Response.StatusCode;
    }

    [Fact]
    public void Over_https_the_cookie_is_host_prefixed_secure_httponly_and_lax()
    {
        var context = Context();
        SessionCookie.Write(context, "ticket", 3600, persistent: true);

        var header = context.Response.Headers.SetCookie.ToString();
        Assert.StartsWith($"{SessionCookie.SecureName}=ticket", header);
        Assert.Contains("secure", header, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("httponly", header, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=lax", header, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("path=/", header, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("domain=", header, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("max-age=3600", header, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void A_session_cookie_has_no_expiry_and_plain_http_uses_the_unprefixed_name()
    {
        var context = Context(https: false);
        SessionCookie.Write(context, "ticket", 3600, persistent: false);

        var header = context.Response.Headers.SetCookie.ToString();
        Assert.StartsWith($"{SessionCookie.PlainName}=ticket", header);
        Assert.DoesNotContain("max-age", header, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("expires", header, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("secure", header, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("httponly", header, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Clear_expires_the_cookie_with_the_same_scope()
    {
        var context = Context();
        SessionCookie.Clear(context);

        var header = context.Response.Headers.SetCookie.ToString();
        Assert.StartsWith($"{SessionCookie.SecureName}=;", header);
        Assert.Contains("path=/", header, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("expires=Thu, 01 Jan 1970", header, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Read_finds_either_cookie_name_and_ignores_an_empty_value()
    {
        Assert.Equal("a", SessionCookie.Read(Context(cookie: $"{SessionCookie.SecureName}=a").Request));
        Assert.Equal("b", SessionCookie.Read(Context(cookie: $"{SessionCookie.PlainName}=b").Request));
        Assert.Null(SessionCookie.Read(Context(cookie: $"{SessionCookie.SecureName}=").Request));
        Assert.Null(SessionCookie.Read(Context().Request));
    }

    [Theory]
    [InlineData("web", true)]
    [InlineData("Web", false)]
    [InlineData("", false)]
    [InlineData("mobile", false)]
    public void Only_the_exact_client_header_value_marks_a_browser(string value, bool expected) =>
        Assert.Equal(expected, SessionCookie.IsBrowserClient(Context(client: value).Request));

    [Theory]
    [InlineData("POST")]
    [InlineData("PUT")]
    [InlineData("PATCH")]
    [InlineData("DELETE")]
    public async Task A_cookie_request_that_changes_state_needs_the_client_header(string method)
    {
        var cookie = $"{SessionCookie.SecureName}=ticket";

        Assert.Equal(StatusCodes.Status403Forbidden, await RunGuardAsync(Context(method, cookie: cookie)));
        Assert.Equal(200, await RunGuardAsync(Context(method, cookie: cookie, client: SessionCookie.ClientHeaderValue)));
    }

    [Fact]
    public async Task Reads_bearer_calls_and_cookieless_calls_are_not_affected()
    {
        var cookie = $"{SessionCookie.SecureName}=ticket";

        Assert.Equal(200, await RunGuardAsync(Context("GET", cookie: cookie)));
        Assert.Equal(200, await RunGuardAsync(Context("POST", authorization: "Bearer abc", cookie: cookie)));
        Assert.Equal(200, await RunGuardAsync(Context("POST")));
    }
}
