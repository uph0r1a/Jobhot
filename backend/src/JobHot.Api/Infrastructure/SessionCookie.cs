using Microsoft.AspNetCore.Authentication.BearerToken;

namespace JobHot.Api.Infrastructure;

/// <summary>
/// Browser sign-in without a token in JavaScript (SEC-10, NEW-136). The web front end sends <c>X-JobHot-Client: web</c>; on login the API then puts the
/// same protected ticket it would have returned in the body into a host-only, <c>Secure</c> (over https), <c>HttpOnly</c>, <c>SameSite=Lax</c> cookie and
/// leaves the body's token out. Other clients (scripts, the contract harness, the operator CLI) leave the header off and keep the bearer token in the body.
/// A request may carry either; <c>Authorization</c> wins when both are present.
/// </summary>
public static class SessionCookie
{
    public const string ClientHeader = "X-JobHot-Client";
    public const string ClientHeaderValue = "web";

    /// <summary>The <c>__Host-</c> prefix makes a browser refuse the cookie unless it is Secure, has Path=/ and no Domain (so a sibling subdomain cannot set it).</summary>
    public const string SecureName = "__Host-jobhot_session";

    /// <summary>Plain http (local development over http://localhost) cannot carry a Secure cookie, so it uses an unprefixed name.</summary>
    public const string PlainName = "jobhot_session";

    public static bool IsBrowserClient(HttpRequest request) =>
        request.Headers.TryGetValue(ClientHeader, out var value) && string.Equals(value.ToString(), ClientHeaderValue, StringComparison.Ordinal);

    public static string? Read(HttpRequest request)
    {
        var value = request.Cookies[SecureName];
        if (string.IsNullOrEmpty(value)) value = request.Cookies[PlainName];
        return string.IsNullOrEmpty(value) ? null : value;
    }

    private static CookieOptions Options(HttpRequest request) => new()
    {
        HttpOnly = true,
        Secure = request.IsHttps,
        SameSite = SameSiteMode.Lax,
        Path = "/",
        IsEssential = true,
    };

    /// <summary>A persistent cookie lives as long as the token; otherwise it is a session cookie that goes when the browser closes.</summary>
    public static void Write(HttpContext http, string token, int lifetimeSeconds, bool persistent)
    {
        var options = Options(http.Request);
        if (persistent) options.MaxAge = TimeSpan.FromSeconds(lifetimeSeconds);

        http.Response.Cookies.Append(http.Request.IsHttps ? SecureName : PlainName, token, options);
    }

    public static void Clear(HttpContext http)
    {
        var options = Options(http.Request);
        http.Response.Cookies.Delete(http.Request.IsHttps ? SecureName : PlainName, options);
    }

    /// <summary>Bearer authentication that also accepts the session cookie when there is no <c>Authorization</c> header.</summary>
    public static IServiceCollection AddJobHotAuthentication(this IServiceCollection services)
    {
        services
            .AddAuthentication(BearerTokenDefaults.AuthenticationScheme)
            .AddBearerToken(options =>
            {
                options.Events.OnMessageReceived = context =>
                {
                    if (string.IsNullOrEmpty(context.Request.Headers.Authorization.ToString()) && Read(context.Request) is { } token)
                        context.Token = token;

                    return Task.CompletedTask;
                };
            });

        return services;
    }

    /// <summary>
    /// CSRF guard for cookie sessions: a state-changing request that carries the session cookie but not the <c>Authorization</c> header must also carry
    /// <c>X-JobHot-Client: web</c>. A page on another origin cannot add that header without a CORS preflight, which the CORS policy refuses for any
    /// origin that is not listed; this is the second layer after the unlisted-origin gate (CorsSetup).
    /// </summary>
    public static IApplicationBuilder UseJobHotCsrfGuard(this IApplicationBuilder app) => app.UseMiddleware<CsrfGuard>();
}

public sealed class CsrfGuard(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context)
    {
        var request = context.Request;
        var unsafeMethod = HttpMethods.IsPost(request.Method) || HttpMethods.IsPut(request.Method) || HttpMethods.IsPatch(request.Method) || HttpMethods.IsDelete(request.Method);

        if (unsafeMethod
            && string.IsNullOrEmpty(request.Headers.Authorization.ToString())
            && SessionCookie.Read(request) is not null
            && !SessionCookie.IsBrowserClient(request))
        {
            await ExceptionHandling.WriteErrorAsync(context, StatusCodes.Status403Forbidden, "csrf_required", "Yêu cầu thiếu tiêu đề xác thực nguồn gốc.", context.RequestAborted);
            return;
        }

        await next(context);
    }
}
