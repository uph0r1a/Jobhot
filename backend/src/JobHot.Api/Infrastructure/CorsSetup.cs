namespace JobHot.Api.Infrastructure;

/// <summary>
/// Settings under <c>Cors:</c> (environment variables <c>Cors__AllowedOrigins__0</c>, ...). Only needed when the UI and the API are on
/// DIFFERENT origins (VER-02: <c>example.com</c> calling <c>api.example.com</c>); with one origin (Caddy or the Vercel proxy, VER-03) leave the list empty.
/// </summary>
public sealed class CorsSettings
{
    public const string Section = "Cors";

    /// <summary>Exact origins allowed to call the API from a browser: <c>https://example.com</c>, no path, no trailing slash, no <c>*</c>.</summary>
    public string[] AllowedOrigins { get; init; } = [];

    /// <summary>
    /// Send <c>Access-Control-Allow-Credentials: true</c> so the browser attaches cookies. Required for the cookie session (SEC-10) when the UI
    /// and the API are on different origins of one site; not needed behind one origin (Caddy, the Vercel proxy). Always for the exact origins above, never <c>*</c>.
    /// </summary>
    public bool AllowCredentials { get; init; }

    /// <summary>
    /// Refuse POST / PUT / PATCH / DELETE whose <c>Origin</c> header names a site that is neither listed nor this API itself (403). CORS only stops a
    /// foreign page from READING the answer; the request still runs. This stops it running at all, which is what protects a cookie session
    /// (CSRF). Requests without an <c>Origin</c> header (curl, servers, same-origin GETs) are unaffected.
    /// </summary>
    public bool RejectUnlistedOrigins { get; init; } = true;
}

public static class CorsSetup
{
    public const string PolicyName = "frontend";

    public static CorsSettings Load(IConfiguration configuration, IHostEnvironment environment)
    {
        var settings = configuration.GetSection(CorsSettings.Section).Get<CorsSettings>() ?? new CorsSettings();
        EnsureValid(settings, environment.IsDevelopment());
        return settings;
    }

    /// <summary>
    /// Everything that is wrong with the allowed origins. A browser sends <c>Origin</c> as <c>scheme://host[:port]</c> in lower case, without a default port
    /// and without a path, so anything else in the list can never match and would be a silent "CORS is broken" later. Development may use plain http
    /// (<c>http://localhost:5173</c>); everywhere else an origin must be https.
    /// </summary>
    public static IReadOnlyList<string> Problems(CorsSettings settings, bool development)
    {
        var problems = new List<string>();

        if (settings.AllowCredentials && settings.AllowedOrigins.Length == 0)
            problems.Add("Cors:AllowCredentials is true but Cors:AllowedOrigins is empty.");

        for (var i = 0; i < settings.AllowedOrigins.Length; i++)
        {
            var origin = settings.AllowedOrigins[i];
            var name = $"Cors:AllowedOrigins:{i} \"{origin}\"";

            if (origin.Contains('*', StringComparison.Ordinal))
            {
                problems.Add($"{name} contains `*`: list every origin explicitly (a wildcard cannot be combined with credentials and hides typos).");
                continue;
            }

            if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) || uri.Host.Length == 0)
            {
                problems.Add($"{name} is not an absolute URL; use the form https://example.com.");
                continue;
            }

            if (uri.Scheme != Uri.UriSchemeHttps && !(development && uri.Scheme == Uri.UriSchemeHttp))
            {
                problems.Add($"{name} must use https{(development ? " or http" : " (http is allowed in Development only)")}.");
                continue;
            }

            // GetLeftPart(Authority) is exactly what a browser sends: scheme://host[:port], default port dropped, no path/query/fragment/user info.
            if (!string.Equals(origin, uri.GetLeftPart(UriPartial.Authority), StringComparison.OrdinalIgnoreCase))
                problems.Add($"{name} must be only scheme://host[:port], exactly as a browser sends it: no path, query, fragment, user info, trailing slash or default port. Use \"{uri.GetLeftPart(UriPartial.Authority)}\".");
        }

        return problems;
    }

    public static void EnsureValid(CorsSettings settings, bool development)
    {
        var problems = Problems(settings, development);
        if (problems.Count > 0) throw new InvalidOperationException("Invalid Cors configuration: " + string.Join(" ", problems));
    }

    public static IServiceCollection AddJobHotCors(this IServiceCollection services, IConfiguration configuration, IHostEnvironment environment)
    {
        var settings = Load(configuration, environment);
        services.AddSingleton(settings);
        services.AddCors(options => options.AddPolicy(PolicyName, policy =>
        {
            if (settings.AllowedOrigins.Length == 0) return;

            policy
                .WithOrigins(settings.AllowedOrigins)
                .WithMethods("GET", "POST", "PUT", "PATCH", "DELETE")
                .WithHeaders("Content-Type", "Authorization", SessionCookie.ClientHeader)
                // Split-origin deployment (VER-02): the browser hides every response header except the CORS-safelisted ones from the page's
                // script unless it is listed here. The CV download reads Content-Disposition for the file name; rate-limited (429) answers carry Retry-After.
                .WithExposedHeaders("Content-Disposition", "Retry-After")
                // A JSON POST or any call with Authorization is preflighted; let the browser reuse the answer instead of asking every time.
                .SetPreflightMaxAge(TimeSpan.FromHours(1));

            if (settings.AllowCredentials) policy.AllowCredentials();
        }));

        return services;
    }

    /// <summary>CORS headers and preflight answers, then the unlisted-origin check. Replaces <c>app.UseCors("frontend")</c>.</summary>
    public static IApplicationBuilder UseJobHotCors(this IApplicationBuilder app)
    {
        app.UseCors(PolicyName);

        var settings = app.ApplicationServices.GetRequiredService<CorsSettings>();
        return settings is { RejectUnlistedOrigins: true, AllowedOrigins.Length: > 0 } ? app.UseMiddleware<UnlistedOriginGate>() : app;
    }
}

/// <summary>See <see cref="CorsSettings.RejectUnlistedOrigins"/>.</summary>
public sealed class UnlistedOriginGate(RequestDelegate next, CorsSettings settings)
{
    private readonly HashSet<string> _allowed = new(settings.AllowedOrigins, StringComparer.OrdinalIgnoreCase);

    public async Task InvokeAsync(HttpContext context)
    {
        var request = context.Request;
        var unsafeMethod = HttpMethods.IsPost(request.Method) || HttpMethods.IsPut(request.Method) || HttpMethods.IsPatch(request.Method) || HttpMethods.IsDelete(request.Method);

        if (unsafeMethod && request.Headers.TryGetValue("Origin", out var values))
        {
            // Compared as one string: a repeated header ("a, b") or the literal "null" of a sandboxed page can never equal a listed origin.
            var origin = values.ToString();
            var own = $"{request.Scheme}://{request.Host}";
            if (!_allowed.Contains(origin) && !string.Equals(origin, own, StringComparison.OrdinalIgnoreCase))
            {
                await ExceptionHandling.WriteErrorAsync(context, StatusCodes.Status403Forbidden, "forbidden_origin", "Nguồn gửi yêu cầu không được phép.", context.RequestAborted);
                return;
            }
        }

        await next(context);
    }
}
