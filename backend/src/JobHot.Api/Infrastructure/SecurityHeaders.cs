namespace JobHot.Api.Infrastructure;

public static class SecurityHeaders
{
    /// <summary>Headers for a JSON-only API (SEC-18). Nothing it returns should ever be framed or sniffed, and nothing is cached unless the endpoint says so.</summary>
    public static IApplicationBuilder UseApiSecurityHeaders(this IApplicationBuilder app) =>
        app.Use(async (context, next) =>
        {
            context.Response.OnStarting(() =>
            {
                var headers = context.Response.Headers;
                headers["X-Content-Type-Options"] = "nosniff";
                headers["X-Frame-Options"] = "DENY";
                headers["Referrer-Policy"] = "no-referrer";
                headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
                headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'";
                // no-store unless the endpoint chose a policy itself (only the avatar does: its URL changes with every upload).
                if (!headers.ContainsKey("Cache-Control")) headers["Cache-Control"] = "no-store";
                return Task.CompletedTask;
            });

            await next();
        });
}
