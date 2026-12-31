using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Jobs;

public sealed record JobDetail(Job Job, IReadOnlyList<RelatedJob> Related);

public sealed class JobQueryService(IJobRepository jobs, StatsCache? statsCache = null)
{
    /// <summary>NEW-108: the most rows one public request can get, whatever it asks for.</summary>
    public const int MaxPageSize = 50;

    public Task<PagedResult<Job>> SearchAsync(JobSearchCriteria criteria, CancellationToken ct) =>
        jobs.SearchActiveAsync(Normalize(criteria), ct);

    public async Task<Result<JobDetail>> GetAsync(int id, CancellationToken ct)
    {
        if (id <= 0) return new Error(ErrorKind.Validation, "job.invalid_id", "ID công việc không hợp lệ.");

        var job = await jobs.FindActiveAsync(id, ct);
        if (job is null) return new Error(ErrorKind.NotFound, "job.not_found", "Không tìm thấy công việc.");

        return Result<JobDetail>.Success(new JobDetail(job, await jobs.GetRelatedAsync(job, ct)));
    }

    public Task<SiteStats> GetStatsAsync(CancellationToken ct) =>
        statsCache is null ? jobs.GetStatsAsync(ct) : statsCache.GetAsync(jobs.GetStatsAsync, ct);

    private static JobSearchCriteria Normalize(JobSearchCriteria c) => c with
    {
        Keyword = Clean(c.Keyword),
        WorkType = Clean(c.WorkType),
        Level = Clean(c.Level),
        Location = Clean(c.Location),
        Category = Clean(c.Category),
        Page = c.Page is null ? null : Math.Max(1, c.Page.Value),
        PageSize = Math.Clamp(c.PageSize, 1, MaxPageSize),
    };

    /// <summary>NFC-normalise and trim user text before it reaches a query (AGENTS.md); empty becomes null.</summary>
    private static string? Clean(string? value)
    {
        var text = value?.Normalize(NormalizationForm.FormC).Trim();
        return string.IsNullOrEmpty(text) ? null : text;
    }
}
