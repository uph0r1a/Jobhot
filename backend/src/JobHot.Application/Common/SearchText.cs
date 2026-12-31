using System.Globalization;
using System.Text;

namespace JobHot.Application.Common;

/// <summary>Accent-insensitive matching for job search (FEAT-08), the same rule as <c>src/lib/searchText.ts</c>.</summary>
public static class SearchText
{
    public static string Fold(string? text)
    {
        var folded = new StringBuilder();
        foreach (var c in (text ?? string.Empty).Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
            var lower = char.ToLowerInvariant(c);
            folded.Append(lower == 'đ' ? 'd' : lower);
        }

        return folded.ToString();
    }

    /// <summary>True when every word of <paramref name="query"/> occurs somewhere in the fields. An empty query matches.</summary>
    public static bool Matches(string? query, params string?[] fields)
    {
        var haystack = Fold(string.Join('\n', fields));
        return Fold(query).Split(' ', StringSplitOptions.RemoveEmptyEntries).All(word => haystack.Contains(word, StringComparison.Ordinal));
    }
}
