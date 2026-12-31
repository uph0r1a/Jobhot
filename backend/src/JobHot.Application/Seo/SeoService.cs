using JobHot.Application.Abstractions;
using JobHot.Domain;

namespace JobHot.Application.Seo;

/// <summary>A finished answer for a crawler: the status code and the HTML document.</summary>
public sealed record SeoPage(int Status, string Html);

/// <summary>FEAT-34 (ADR 0007, phase 3): which job gets which answer, and what goes in the sitemaps.</summary>
public sealed class SeoService(IJobRepository jobs, TimeProvider clock)
{
    /// <summary>The sitemap protocol's limit for one file.</summary>
    public const int MaxSitemapUrls = 50_000;

    public async Task<SeoPage> JobPageAsync(int id, string origin, CancellationToken ct)
    {
        var job = id > 0 ? await jobs.FindForSeoAsync(id, ct) : null;

        // Deadlines are Vietnamese calendar days (NEW-77), the same rule as applying.
        var today = JobCalendar.Today(clock);

        return job switch
        {
            { Status: JobStatus.Active } when job.Deadline is null || job.Deadline >= today => new SeoPage(200, SeoHtml.Job(job, origin)),
            { Status: JobStatus.Active or JobStatus.Closed } => new SeoPage(410, SeoHtml.Gone(origin)),
            _ => new SeoPage(404, SeoHtml.NotFound(origin)),
        };
    }

    public async Task<string> JobsSitemapAsync(string origin, CancellationToken ct) =>
        Sitemaps.Jobs(await jobs.ListSitemapJobsAsync(MaxSitemapUrls, ct), origin);
}
