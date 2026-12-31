using System.Security.Cryptography;
using System.Text;
using JobHot.Application.Seo;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Net.Http.Headers;

namespace JobHot.Api.Endpoints;

/// <summary>
/// FEAT-34 (ADR 0007): documents for crawlers, outside /api/v1. The proxy sends bot requests for a job page and everyone's /sitemap*.xml here.
/// The rate limiter's general class applies.
/// </summary>
public static class SeoEndpoints
{
    public static IEndpointRouteBuilder MapSeo(this IEndpointRouteBuilder app)
    {
        app.MapGet("/seo/jobs/{id:int}", async (int id, HttpContext http, SeoService seo, IConfiguration configuration, CancellationToken ct) =>
        {
            var page = await seo.JobPageAsync(id, Origin(http.Request, configuration), ct);
            return Cached(http, page.Html, "text/html; charset=utf-8", page.Status, maxAge: 300);
        }).ExcludeFromDescription();

        app.MapGet("/sitemap.xml", (HttpContext http, IConfiguration configuration) =>
            Xml(http, Sitemaps.Index(Origin(http.Request, configuration)))).ExcludeFromDescription();

        app.MapGet("/sitemap-pages.xml", (HttpContext http, IConfiguration configuration) =>
            Xml(http, Sitemaps.Pages(Origin(http.Request, configuration)))).ExcludeFromDescription();

        app.MapGet("/sitemap-jobs.xml", async (HttpContext http, SeoService seo, IMemoryCache cache, IConfiguration configuration, CancellationToken ct) =>
        {
            var origin = Origin(http.Request, configuration);
            var key = "sitemap-jobs:" + origin;
            if (!cache.TryGetValue(key, out string? xml) || xml is null)
            {
                xml = await seo.JobsSitemapAsync(origin, ct);
                // Without a configured site address the key comes from the Host header, so nothing is stored.
                if (SiteUrl(configuration) is not null) cache.Set(key, xml, TimeSpan.FromMinutes(10));
            }

            return Xml(http, xml);
        }).ExcludeFromDescription();

        return app;
    }

    private static string? SiteUrl(IConfiguration configuration) =>
        configuration["Email:Smtp:SiteUrl"]?.Trim().TrimEnd('/') is { Length: > 0 } url ? url : null;

    // Required outside Development (StartupConfiguration); the request's own address is only for local runs.
    private static string Origin(HttpRequest request, IConfiguration configuration) =>
        SiteUrl(configuration) ?? $"{request.Scheme}://{request.Host}";

    private static IResult Xml(HttpContext http, string xml) => Cached(http, xml, "application/xml; charset=utf-8", 200, maxAge: 600);

    private static IResult Cached(HttpContext http, string body, string contentType, int status, int maxAge)
    {
        var etag = $"\"{Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(body)), 0, 16)}\"";
        http.Response.Headers.CacheControl = $"public, max-age={maxAge}";
        http.Response.Headers.ETag = etag;

        if (status == 200 && http.Request.GetTypedHeaders().IfNoneMatch.Any(tag => tag.Compare(new EntityTagHeaderValue(etag), useStrongComparison: false)))
            return Results.StatusCode(StatusCodes.Status304NotModified);

        return Results.Text(body, contentType, Encoding.UTF8, status);
    }
}
