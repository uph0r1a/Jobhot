using System.Globalization;
using System.Text;
using JobHot.Domain;

namespace JobHot.Application.Jobs;

/// <summary>The columns of one public job that searching, filtering and sorting read. CreatedAt is UTC.</summary>
public sealed record SearchRow(int Id, string Title, string Company, string? Category, string Location, string WorkType, string Level, string? WorkMode,
    string? Experience, string?[] Text, long? SalaryMin, long? SalaryMax, string? SalaryCurrency, DateTime? CreatedAt, DateOnly? Deadline)
{
    /// <summary>NEW-238: the searchable text and the place, already folded (see <see cref="JobSearch.Index"/>). Null until indexed.</summary>
    public string? Folded { get; init; }
    public string? FoldedPlace { get; init; }
}

/// <summary>The values of one facet are joined with U+001F, which no name contains.</summary>
public sealed record SearchRequest(string? Keyword, string? Location, string? Type, string? Level, string? Category, string? Mode, string? Experience,
    string? Company, string? Salary, string? Posted, string? Sort, int Page, int PageSize);

public sealed record FacetValue(string Value, int Count);

public sealed record SearchFacets(IReadOnlyList<FacetValue> Type, IReadOnlyList<FacetValue> Level, IReadOnlyList<FacetValue> Category,
    IReadOnlyList<FacetValue> Mode, IReadOnlyList<FacetValue> Experience, IReadOnlyList<FacetValue> Company);

public sealed record SearchHits(IReadOnlyList<int> Ids, int Total, SearchFacets Facets, IReadOnlyList<string> Words);

/// <summary>
/// FEAT-07: the rules the browser applied to the whole job set, now applied here so it receives one page. Accent-free matching is the same as
/// <c>src/lib/searchText.ts</c>. It runs over the whole open set, held folded in memory by <see cref="SearchIndex"/>: right for tens of thousands
/// of jobs, not for hundreds of thousands.
/// </summary>
public static class JobSearch
{
    public const int MaxPageSize = 50;
    private const int MaxQuery = 200;
    private const int MaxWords = 300;

    public static string Fold(string value)
    {
        var text = new StringBuilder(value.Length);
        foreach (var c in value.Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
            var lower = char.ToLowerInvariant(c);
            text.Append(lower == 'đ' ? 'd' : lower);
        }
        return text.ToString();
    }

    /// <summary>Folds each row once and lets go of the original long texts.</summary>
    public static IReadOnlyList<SearchRow> Index(IReadOnlyList<SearchRow> rows) =>
        rows.Select(r => r with { Folded = Haystack(r), FoldedPlace = Fold(r.Location), Text = [] }).ToArray();

    private static string Haystack(SearchRow r) =>
        Fold(string.Join('\n', new[] { r.Title, r.Company, r.Category, r.Location }.Concat(r.Text).Where(f => !string.IsNullOrEmpty(f))));

    public static SearchHits Run(IReadOnlyList<SearchRow> rows, SearchRequest request, IReadOnlyCollection<int> featured, DateTime now)
    {
        var words = Words(request.Keyword);
        var place = Words(request.Location);
        var chosen = new[] { request.Type, request.Level, request.Category, request.Mode, request.Experience, request.Company }
            .Select(value => (value ?? "").Split('\u001f', StringSplitOptions.RemoveEmptyEntries).ToHashSet(StringComparer.Ordinal)).ToArray();
        Func<SearchRow, string?>[] fields = [r => r.WorkType, r => r.Level, r => r.Category, r => r.WorkMode, r => r.Experience, r => r.Company];

        var matched = rows.Where(r =>
                fields.Select((field, i) => chosen[i].Count == 0 || chosen[i].Contains(field(r) ?? "")).All(ok => ok) &&
                MatchesSalary(r, request.Salary) && MatchesPosted(r, request.Posted, now) &&
                (place.Length == 0 || Contains(place, r.FoldedPlace ?? Fold(r.Location))) &&
                (words.Length == 0 || Contains(words, r.Folded ?? Haystack(r))))
            .OrderByDescending(r => r.CreatedAt).ThenBy(r => r.Id);

        // Sorting is stable, so ties keep "newest first". Missing values go last. Paid placements lead the default order only.
        IEnumerable<SearchRow> ordered = request.Sort switch
        {
            "deadline" => matched.OrderBy(r => r.Deadline ?? DateOnly.MaxValue),
            "salary" => matched.OrderByDescending(r => IsVnd(r) ? r.SalaryMax ?? r.SalaryMin ?? -1 : -1),
            _ => matched.OrderByDescending(r => featured.Contains(r.Id)),
        };
        var all = ordered.ToList();

        var size = Math.Clamp(request.PageSize, 1, MaxPageSize);
        var skip = (long)(Math.Max(1, request.Page) - 1) * size;
        var ids = skip >= all.Count ? [] : all.Skip((int)skip).Take(size).Select(r => r.Id).ToList();

        // Facets count every open job (not only the matches), so a box never disappears because another was ticked.
        List<FacetValue> Facet(Func<SearchRow, string?> field) => rows.Select(field).Where(v => !string.IsNullOrEmpty(v))
            .GroupBy(v => v!, StringComparer.Ordinal).Select(g => new FacetValue(g.Key, g.Count()))
            .OrderByDescending(f => f.Count).ThenBy(f => f.Value, StringComparer.Ordinal).ToList();

        var suggestions = rows.SelectMany(r => new[] { r.Title, r.Company, r.Category }).Where(v => !string.IsNullOrEmpty(v))
            .Select(v => v!).Distinct(StringComparer.Ordinal).Take(MaxWords).ToList();

        return new SearchHits(ids, all.Count,
            new SearchFacets(Facet(fields[0]), Facet(fields[1]), Facet(fields[2]), Facet(fields[3]), Facet(fields[4]), Facet(fields[5])), suggestions);
    }

    private static string[] Words(string? query) =>
        Fold(query is { Length: > MaxQuery } ? query[..MaxQuery] : query ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries).Distinct().ToArray();

    private static bool Contains(string[] words, string haystack) => words.All(word => haystack.Contains(word, StringComparison.Ordinal));

    private static bool IsVnd(SearchRow row) => string.IsNullOrEmpty(row.SalaryCurrency) || row.SalaryCurrency == "VND";

    private static bool MatchesSalary(SearchRow row, string? band)
    {
        // "from-to" in millions of VND; anything else is ignored. A posting with no VND number matches no band.
        var parts = (band ?? "").Split('-');
        if (parts.Length != 2 || !int.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var from)) return true;
        var to = int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var value) ? value * 1_000_000L : long.MaxValue;
        return IsVnd(row) && (row.SalaryMin ?? row.SalaryMax) is not null && (row.SalaryMin ?? 0) <= to && (row.SalaryMax ?? long.MaxValue) >= from * 1_000_000L;
    }

    private static bool MatchesPosted(SearchRow row, string? days, DateTime now) =>
        days is not ("1" or "7" or "30") || (row.CreatedAt is { } created && now - created <= TimeSpan.FromDays(int.Parse(days, CultureInfo.InvariantCulture)));
}

public interface IJobSearchRepository
{
    /// <summary>Every posting the public can see now (active, not deleted, deadline not passed).</summary>
    Task<IReadOnlyList<SearchRow>> ListOpenAsync(CancellationToken ct);
    Task<IReadOnlyList<Job>> GetAsync(IReadOnlyList<int> ids, CancellationToken ct);
}
