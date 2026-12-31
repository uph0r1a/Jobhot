using System.Globalization;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Alerts;

/// <summary>A job seeker's saved search (FEAT-15). <paramref name="Query"/> is the query string of the job search page.</summary>
public sealed record SavedSearch(int Id, int UserId, string Label, string Query, bool Alerts);

/// <summary>A search with alerts on, and where its mail goes.</summary>
public sealed record AlertSubscription(SavedSearch Search, string Email, string Name);

public sealed record AlertSection(string Label, IReadOnlyList<Job> Jobs, string UnsubscribePath);

public interface ISavedSearchRepository
{
    Task<IReadOnlyList<SavedSearch>> ListAsync(int userId, CancellationToken ct);

    /// <summary>One row per account and query: saving the same query again returns the existing row.</summary>
    Task<SavedSearch> AddAsync(int userId, string label, string query, CancellationToken ct);

    Task SetAlertsAsync(int id, bool on, CancellationToken ct);

    Task DeleteAsync(int userId, int id, CancellationToken ct);

    /// <summary>Searches with alerts on whose owner is an active job seeker.</summary>
    Task<IReadOnlyList<AlertSubscription>> ListAlertingAsync(CancellationToken ct);

    Task<IReadOnlyList<int>> CoveredJobIdsAsync(int searchId, CancellationToken ct);

    Task CoverAsync(int searchId, IReadOnlyList<int> jobIds, CancellationToken ct);
}

public interface IJobAlertMailer
{
    /// <summary>Delivers before returning and throws when it cannot, so an undelivered job is offered again next time.</summary>
    Task SendAsync(string toEmail, string toName, IReadOnlyList<AlertSection> sections, CancellationToken ct);
}

public sealed record DigestOutcome(int Sent, int Failed);

public sealed class SavedSearchService(ISavedSearchRepository searches, IJobRepository jobs, IHasher hasher, TimeProvider clock)
{
    public const int MaxPerAccount = 10;
    public const int MaxLabelLength = 200;
    public const int MaxQueryLength = 500;
    public const int MaxJobsPerSearch = 20;

    private static readonly Error Invalid = new(ErrorKind.Validation, "saved_search.invalid", "Tìm kiếm không hợp lệ.");
    private static readonly Error Full = new(ErrorKind.Conflict, "saved_search.limit", "Bạn đã lưu tối đa 10 tìm kiếm. Hãy xóa bớt.");
    private static readonly Error Missing = new(ErrorKind.NotFound, "saved_search.not_found", "Không tìm thấy tìm kiếm đã lưu.");
    private static readonly Error BadLink = new(ErrorKind.Validation, "saved_search.bad_link", "Liên kết hủy nhận email không hợp lệ.");

    public Task<IReadOnlyList<SavedSearch>> ListAsync(int userId, CancellationToken ct) => searches.ListAsync(userId, ct);

    public async Task<Result<SavedSearch>> SaveAsync(int userId, string? label, string? query, bool alerts, CancellationToken ct)
    {
        var name = Input.Clean(label);
        var filters = (query ?? string.Empty).Trim().TrimStart('?');
        if (name.Length is 0 or > MaxLabelLength || filters.Length is 0 or > MaxQueryLength) return Invalid;

        var existing = await searches.ListAsync(userId, ct);
        var saved = existing.FirstOrDefault(s => s.Query == filters);
        if (saved is null)
        {
            if (existing.Count >= MaxPerAccount) return Full;
            saved = await searches.AddAsync(userId, name, filters, ct);
        }

        if (alerts && !saved.Alerts) await TurnOnAsync(saved, ct);
        return Result<SavedSearch>.Success(saved with { Alerts = saved.Alerts || alerts });
    }

    public async Task<Result<SavedSearch>> SetAlertsAsync(int userId, int id, bool on, CancellationToken ct)
    {
        var saved = (await searches.ListAsync(userId, ct)).FirstOrDefault(s => s.Id == id);
        if (saved is null) return Missing;

        if (on && !saved.Alerts) await TurnOnAsync(saved, ct);
        else if (!on) await searches.SetAlertsAsync(id, false, ct);
        return Result<SavedSearch>.Success(saved with { Alerts = on });
    }

    public Task DeleteAsync(int userId, int id, CancellationToken ct) => searches.DeleteAsync(userId, id, ct);

    /// <summary>The link in every alert mail: it needs no sign-in, only the keyed hash of the search's id.</summary>
    public async Task<Result<bool>> UnsubscribeAsync(int id, string? token, CancellationToken ct)
    {
        if (!string.Equals(token, Token(id), StringComparison.Ordinal)) return BadLink;

        await searches.SetAlertsAsync(id, false, ct);
        return Result<bool>.Success(true);
    }

    /// <summary>One mail per person, with the jobs their alerting searches have not covered yet.</summary>
    public async Task<DigestOutcome> SendDigestsAsync(IJobAlertMailer mailer, Action<Exception> onFailure, CancellationToken ct)
    {
        var sent = 0;
        var failed = 0;
        foreach (var person in (await searches.ListAlertingAsync(ct)).GroupBy(s => s.Search.UserId))
        {
            var sections = new List<(int SearchId, AlertSection Section)>();
            foreach (var subscription in person)
            {
                var search = subscription.Search;
                var covered = (await searches.CoveredJobIdsAsync(search.Id, ct)).ToHashSet();
                var fresh = (await MatchingAsync(search.Query, ct)).Where(j => !covered.Contains(j.Id)).Take(MaxJobsPerSearch).ToList();
                if (fresh.Count > 0) sections.Add((search.Id, new AlertSection(search.Label, fresh, $"/alerts/unsubscribe?s={search.Id}&t={Uri.EscapeDataString(Token(search.Id))}")));
            }

            if (sections.Count == 0) continue;

            try
            {
                var to = person.First();
                await mailer.SendAsync(to.Email, to.Name, sections.Select(s => s.Section).ToList(), ct);
                foreach (var (searchId, section) in sections) await searches.CoverAsync(searchId, section.Jobs.Select(j => j.Id).ToList(), ct);
                sent++;
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                // one refused address must not stop everyone else's mail
                failed++;
                onFailure(exception);
            }
        }

        return new DigestOutcome(sent, failed);
    }

    private string Token(int id) => hasher.Hash("job-alert", id.ToString(CultureInfo.InvariantCulture));

    // What matches now is already on the site, so it is not news: only jobs that appear (or are approved) later are mailed.
    private async Task TurnOnAsync(SavedSearch search, CancellationToken ct)
    {
        await searches.CoverAsync(search.Id, (await MatchingAsync(search.Query, ct)).Select(j => j.Id).ToList(), ct);
        await searches.SetAlertsAsync(search.Id, true, ct);
    }

    /// <summary>Open jobs matching the page's filters, by the same rules as the page (<c>src/pages/Jobs.tsx</c>).</summary>
    private async Task<IEnumerable<Job>> MatchingAsync(string query, CancellationToken ct)
    {
        var filters = query.Split('&', StringSplitOptions.RemoveEmptyEntries)
            .Select(pair => pair.Split('=', 2))
            .Where(pair => pair.Length == 2)
            .Select(pair => (Key: Decode(pair[0]).Replace("[]", string.Empty, StringComparison.Ordinal), Value: Decode(pair[1])))
            .Where(pair => pair.Value.Length > 0)
            .ToLookup(pair => pair.Key, pair => pair.Value, StringComparer.Ordinal);

        var found = await jobs.SearchActiveAsync(new JobSearchCriteria(), ct);
        var keyword = filters["keyword"].FirstOrDefault();
        var location = filters["location"].FirstOrDefault();
        var today = JobCalendar.Today(clock);
        bool Ticked(string key, string? value) => !filters[key].Any() || (value is not null && filters[key].Contains(value));

        var salary = filters["salary"].FirstOrDefault();

        // "posted" is not applied: a job that is mailed is new to this search already, and one approved late must not be lost.
        return found.Items.Where(j => (j.Deadline is null || j.Deadline >= today) && Ticked("type", j.WorkType) && Ticked("level", j.Level) && Ticked("category", j.CategoryName) && InBand(j, salary)
            && Ticked("mode", j.WorkMode) && Ticked("experience", j.Experience) && Ticked("company", j.Company)
            && SearchText.Matches(keyword, j.Title, j.Company, j.CategoryName, j.Location, j.Description, j.Requirements, j.Responsibilities, j.Benefits)
            && SearchText.Matches(location, j.Location));
    }

    /// <summary>The page's salary filter (<c>src/lib/jobFilters.ts</c>): <c>from-to</c> in million VND, the upper end optional.</summary>
    private static bool InBand(Job job, string? band)
    {
        var parts = band?.Split('-', 2);
        if (parts is not { Length: 2 } || !int.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var from)) return true;

        long to = long.MaxValue;
        if (parts[1].Length > 0)
        {
            if (!int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var upper)) return true;
            to = upper * 1_000_000L;
        }

        if (job.SalaryCurrency != "VND" || (job.SalaryMin is null && job.SalaryMax is null)) return false;
        return (job.SalaryMin ?? 0) <= to && (job.SalaryMax ?? long.MaxValue) >= from * 1_000_000L;
    }

    private static string Decode(string value) => Uri.UnescapeDataString(value.Replace('+', ' '));
}
