using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using JobHot.Application.Files;
using JobHot.Domain;

namespace JobHot.Application.Seo;

/// <summary>
/// schema.org <c>JobPosting</c>, the server copy of src/lib/jobPosting.ts and the HTML half of src/lib/richText.ts.
/// tests/contract/seo-cases.json holds both sides to the same output.
/// </summary>
public static partial class JobPosting
{
    private const double Million = 1_000_000;

    public static JsonObject Build(Job job, string url)
    {
        var description = DescriptionHtml(job);
        var organization = new JsonObject { ["@type"] = "Organization", ["name"] = Nfc(job.Company) };
        if (IsWebAddress(job.CompanyWebsite)) organization["sameAs"] = job.CompanyWebsite;
        // An uploaded logo (FEAT-09) is a path on our own site: search engines need the full address.
        var logo = job.Logo?.StartsWith(LogoUrl.Prefix, StringComparison.Ordinal) == true ? new Uri(new Uri(url), job.Logo).AbsoluteUri : job.Logo;
        if (IsWebAddress(logo)) organization["logo"] = logo;

        var ld = new JsonObject
        {
            ["@context"] = "https://schema.org",
            ["@type"] = "JobPosting",
            ["title"] = Nfc(job.Title),
            ["description"] = description.Length > 0 ? description : Escape(Nfc(job.Title)),
            ["url"] = url,
            ["hiringOrganization"] = organization,
            ["jobLocation"] = new JsonObject
            {
                ["@type"] = "Place",
                ["address"] = new JsonObject { ["@type"] = "PostalAddress", ["addressLocality"] = Nfc(job.Location), ["addressCountry"] = "VN" },
            },
        };

        if (job.CreatedAt is { } created) ld["datePosted"] = created.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        if (job.Deadline is { } deadline) ld["validThrough"] = deadline.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + "T23:59:59+07:00";
        if (EmploymentType(job.WorkType) is { } type) ld["employmentType"] = type;
        if (!string.IsNullOrEmpty(job.CategoryName)) ld["occupationalCategory"] = Nfc(job.CategoryName);
        if (!string.IsNullOrEmpty(job.Experience)) ld["experienceRequirements"] = Nfc(job.Experience);
        if (SalaryVnd(job.Salary) is var (min, max))
        {
            ld["baseSalary"] = new JsonObject
            {
                ["@type"] = "MonetaryAmount",
                ["currency"] = "VND",
                ["value"] = new JsonObject { ["@type"] = "QuantitativeValue", ["minValue"] = min, ["maxValue"] = max, ["unitText"] = "MONTH" },
            };
        }

        return ld;
    }

    /// <summary>The job text as HTML. Everything the employer typed is encoded; only our own tags are markup.</summary>
    public static string DescriptionHtml(Job job) =>
        RichTextHtml(Nfc(job.Description))
        + Section("Trách nhiệm công việc", job.Responsibilities)
        + Section("Yêu cầu", job.Requirements)
        + Section("Quyền lợi", job.Benefits);

    private static (long Min, long Max)? SalaryVnd(string? text)
    {
        var value = Nfc(text).ToLowerInvariant();
        if (!SalaryUnit().IsMatch(value)) return null;

        var numbers = Number().Matches(value).Select(m => double.Parse(m.Value.Replace(',', '.'), CultureInfo.InvariantCulture)).ToList();
        if (numbers.Count == 0 || numbers[0] <= 0 || numbers[0] > 1_000_000) return null;

        var min = (long)Math.Round(numbers[0] * Million, MidpointRounding.AwayFromZero);
        var max = numbers.Count > 1 && numbers[1] >= numbers[0] && numbers[1] <= 1_000_000 ? (long)Math.Round(numbers[1] * Million, MidpointRounding.AwayFromZero) : min;
        return (min, max);
    }

    private static string? EmploymentType(string workType)
    {
        bool Has(params string[] words) => words.Any(word => workType.Contains(word, StringComparison.OrdinalIgnoreCase));
        if (Has("part")) return "PART_TIME";
        if (Has("thực tập", "intern")) return "INTERN";
        if (Has("hợp đồng", "contract", "freelance")) return "CONTRACTOR";
        if (Has("tạm thời", "temporary")) return "TEMPORARY";
        return Has("full") ? "FULL_TIME" : null;
    }

    private static string Section(string title, string? text)
    {
        var lines = (text ?? "").Split('\n')
            .Select(line => (Bullet().Match(line) is { Success: true } b ? b.Groups[1].Value : Numbered().Match(line) is { Success: true } n ? n.Groups[2].Value : line).Trim())
            .Where(line => line.Length > 0)
            .ToList();
        return lines.Count == 0 ? "" : $"<h3>{title}</h3><ul>{string.Concat(lines.Select(line => $"<li>{InlineHtml(line)}</li>"))}</ul>";
    }

    private static string RichTextHtml(string text)
    {
        var html = new StringBuilder();
        string? open = null; // "p" (lines of one paragraph block), "ul" or "ol"
        void Close()
        {
            if (open is "ul" or "ol") html.Append("</").Append(open).Append('>');
            open = null;
        }

        foreach (var line in text.Split('\n').Select(l => l.TrimEnd('\r')))
        {
            if (string.IsNullOrWhiteSpace(line))
            {
                Close();
                continue;
            }

            var bullet = Bullet().Match(line);
            var number = Numbered().Match(line);
            var kind = bullet.Success ? "ul" : number.Success ? "ol" : "p";
            if (kind != open)
            {
                Close();
                if (kind != "p") html.Append('<').Append(kind).Append('>');
                open = kind;
            }

            if (kind == "p") html.Append("<p>").Append(InlineHtml(line.Trim())).Append("</p>");
            else html.Append("<li>").Append(InlineHtml(bullet.Success ? bullet.Groups[1].Value : number.Groups[2].Value)).Append("</li>");
        }

        Close();
        return html.ToString();
    }

    private const string Escaped = "\\*_-•.)";

    private static string InlineHtml(string text) =>
        Marked(EscapedMark().Replace(text, m => ((char)(0xE000 + Escaped.IndexOf(m.Groups[1].Value[0]))).ToString()), bold: false, italic: false);

    private static string Marked(string text, bool bold, bool italic)
    {
        var match = Mark().Match(text);
        if (!match.Success)
        {
            var shown = text.Replace("\u2060", "");
            for (var i = 0; i < Escaped.Length; i++) shown = shown.Replace((char)(0xE000 + i), Escaped[i]);
            if (shown.Length == 0) return "";
            return (bold ? "<strong>" : "") + (italic ? "<em>" : "") + Escape(shown) + (italic ? "</em>" : "") + (bold ? "</strong>" : "");
        }

        var isBold = match.Groups[1].Success;
        var start = match.Index + match.Groups[2].Length;
        return Marked(text[..start], bold, italic)
            + Marked(match.Groups[isBold ? 1 : 3].Value, bold || isBold, italic || !isBold)
            + Marked(text[(match.Index + match.Length)..], bold, italic);
    }

    internal static string Nfc(string? value) => (value ?? "").Normalize(NormalizationForm.FormC);

    private static string Escape(string value) => value.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");

    private static bool IsWebAddress(string? value) =>
        value is not null && (value.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || value.StartsWith("https://", StringComparison.OrdinalIgnoreCase));

    [GeneratedRegex("triệu|tr(?![A-Za-z0-9_])")]
    private static partial Regex SalaryUnit();

    [GeneratedRegex("[0-9]+(?:[.,][0-9]+)?")]
    private static partial Regex Number();

    [GeneratedRegex(@"^\s*[-•]\s+(.*?)\r?$")]
    private static partial Regex Bullet();

    [GeneratedRegex(@"^\s*([0-9]{1,3})[.)]\s+(.*?)\r?$")]
    private static partial Regex Numbered();

    [GeneratedRegex(@"\\([\\*_\-•.)])")]
    private static partial Regex EscapedMark();

    [GeneratedRegex(@"\*\*(\S(?:.*?\S)??)\*\*|(^|[^\p{L}\p{N}_])_([^\s_](?:.*?[^\s_])??)_(?![\p{L}\p{N}_])")]
    private static partial Regex Mark();
}
