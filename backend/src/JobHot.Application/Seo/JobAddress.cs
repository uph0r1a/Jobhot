using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace JobHot.Application.Seo;

/// <summary>The public job address, <c>/viec-lam/&lt;title&gt;-&lt;id&gt;</c>. Must give the same result as src/lib/jobUrl.ts (tests/contract/seo-cases.json).</summary>
public static partial class JobAddress
{
    private const int MaxSlug = 80;

    public static string Path(int id, string title)
    {
        var slug = Slug(title);
        return string.Create(CultureInfo.InvariantCulture, $"/viec-lam/{(slug.Length > 0 ? slug + "-" : "")}{id}");
    }

    private static string Slug(string title)
    {
        var plain = Marks().Replace(title.Normalize(NormalizationForm.FormD), "").ToLowerInvariant().Replace('đ', 'd');
        var slug = Separators().Replace(plain, "-").Trim('-');
        if (slug.Length <= MaxSlug) return slug;
        var dash = slug[..(MaxSlug + 1)].LastIndexOf('-');
        return slug[..(dash > 0 ? dash : MaxSlug)];
    }

    [GeneratedRegex(@"\p{M}")]
    private static partial Regex Marks();

    [GeneratedRegex("[^a-z0-9]+")]
    private static partial Regex Separators();
}
