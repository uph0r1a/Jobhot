using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Unicode;
using JobHot.Domain;

namespace JobHot.Application.Seo;

/// <summary>The crawler documents. Same job text as the app shows, no extra keywords (ADR 0007).</summary>
public static class SeoHtml
{
    private const int DescriptionLength = 160;

    private static readonly HtmlEncoder Html = HtmlEncoder.Create(UnicodeRanges.All);

    // The default JSON encoders still escape <, > and &, so the data cannot close its <script> element.
    private static readonly JsonSerializerOptions Json = new() { Encoder = JavaScriptEncoder.Create(UnicodeRanges.All) };

    public static string Job(Job job, string origin)
    {
        var url = origin + JobAddress.Path(job.Id, job.Title);
        var title = Html.Encode(JobPosting.Nfc(job.Title));
        var facts = new[] { job.Title, job.Company, job.Location, job.Salary }.Where(f => !string.IsNullOrEmpty(f)).Select(JobPosting.Nfc).ToList();
        var summary = Html.Encode(Truncate(string.Join(" · ", facts), DescriptionLength));
        var link = Html.Encode(url);
        var image = Html.Encode(origin + "/og-image.png");
        var data = JsonSerializer.Serialize(JobPosting.Build(job, url), Json);
        var details = string.Concat(facts.Skip(1).Select(f => $"<li>{Html.Encode(f)}</li>"));

        return Document(
            $"""
            <title>{title} · JobHot</title>
            <meta name="description" content="{summary}">
            <link rel="canonical" href="{link}">
            <meta property="og:type" content="website">
            <meta property="og:site_name" content="JobHot">
            <meta property="og:title" content="{title}">
            <meta property="og:description" content="{summary}">
            <meta property="og:url" content="{link}">
            <meta property="og:image" content="{image}">
            <meta property="og:image:width" content="1200">
            <meta property="og:image:height" content="630">
            <meta property="og:image:alt" content="JobHot - Tìm việc làm nhanh">
            <meta name="twitter:card" content="summary_large_image">
            <meta name="twitter:image" content="{image}">
            <meta name="twitter:title" content="{title}">
            <meta name="twitter:description" content="{summary}">
            <script type="application/ld+json">{data}</script>
            """,
            $"""
            <h1>{title}</h1>
            <ul>{details}</ul>
            {JobPosting.DescriptionHtml(job)}
            <p><a href="{link}">Mở trên JobHot</a></p>
            """);
    }

    public static string Gone(string origin) => Missing(origin, "Tin tuyển dụng đã đóng");

    public static string NotFound(string origin) => Missing(origin, "Không tìm thấy công việc");

    private static string Missing(string origin, string heading) => Document(
        $"""<title>{heading} · JobHot</title><meta name="robots" content="noindex">""",
        $"""<h1>{heading}</h1><p><a href="{Html.Encode(origin + "/jobs")}">Xem việc làm đang tuyển</a></p>""");

    private static string Document(string head, string body) =>
        $"""
        <!DOCTYPE html>
        <html lang="vi">
        <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        {head}
        </head>
        <body>
        {body}
        </body>
        </html>
        """;

    private static string Truncate(string value, int length)
    {
        if (value.Length <= length) return value;
        return value[..(char.IsHighSurrogate(value[length - 1]) ? length - 1 : length)];
    }
}
