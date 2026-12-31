using System.Globalization;
using System.Security;
using System.Text;
using JobHot.Application.Abstractions;

namespace JobHot.Application.Seo;

public static class Sitemaps
{
    /// <summary>The fixed public pages (src/routes/RouteMeta.tsx).</summary>
    public static readonly IReadOnlyList<string> FixedPaths = ["/", "/jobs", "/companies", "/about", "/contact", "/privacy", "/terms"];

    private const string Namespace = "http://www.sitemaps.org/schemas/sitemap/0.9";

    public static string Index(string origin) =>
        Document("sitemapindex", new[] { "/sitemap-pages.xml", "/sitemap-jobs.xml" }.Select(path => Entry("sitemap", origin + path, null)));

    public static string Pages(string origin) => Document("urlset", FixedPaths.Select(path => Entry("url", origin + path, null)));

    public static string Jobs(IEnumerable<SitemapJob> jobs, string origin) =>
        Document("urlset", jobs.Select(job => Entry("url", origin + JobAddress.Path(job.Id, job.Title), job.CreatedAt)));

    private static string Entry(string element, string location, DateTime? modified)
    {
        var lastmod = modified is { } date ? $"<lastmod>{date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}</lastmod>" : "";
        return $"<{element}><loc>{SecurityElement.Escape(location)}</loc>{lastmod}</{element}>";
    }

    private static string Document(string root, IEnumerable<string> entries)
    {
        var xml = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
        xml.Append('<').Append(root).Append(" xmlns=\"").Append(Namespace).Append("\">\n");
        foreach (var entry in entries) xml.Append(entry).Append('\n');
        return xml.Append("</").Append(root).Append(">\n").ToString();
    }
}
