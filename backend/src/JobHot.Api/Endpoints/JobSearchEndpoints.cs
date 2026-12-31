using JobHot.Domain;
using JobHot.Application.Billing;
using JobHot.Application.Jobs;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

internal static class JobSearchEndpoints
{
    internal record JobSearchResponse(IReadOnlyList<JobSummaryDto> Items, int Page, int PageSize, int Total, SearchFacets Facets,
        IReadOnlyList<string> Words, IReadOnlyList<int> FeaturedIds);

    // Public by design (FEAT-07): guests browse open jobs.
    internal static void MapJobSearch(this RouteGroupBuilder api) =>
        api.MapGet("/jobs/search", async (string? keyword, string? location, string? type, string? level, string? category, string? mode, string? experience,
            string? company, string? salary, string? posted, string? sort, int? page, int? pageSize, [FromServices] IJobSearchRepository jobs,
            [FromServices] IBillingRepository billing, [FromServices] SearchIndex index, TimeProvider clock, CancellationToken ct) =>
        {
            var now = clock.GetUtcNow().UtcDateTime;
            var request = new SearchRequest(keyword, location, type, level, category, mode, experience, company, salary, posted, sort,
                Math.Max(1, page ?? 1), Math.Clamp(pageSize ?? 10, 1, JobSearch.MaxPageSize));
            var featured = (await billing.ListFeaturedJobIdsAsync(now, ct)).ToHashSet();
            var hits = JobSearch.Run(await index.GetAsync(jobs.ListOpenAsync, ct), request, featured, now);
            var rows = await jobs.GetAsync(hits.Ids, ct);
            return TypedResults.Ok(new JobSearchResponse(rows.Select(j => JobSummaryDto.From(j, JobCalendar.Today(clock))).ToList(), request.Page, request.PageSize, hits.Total, hits.Facets,
                hits.Words, hits.Ids.Where(featured.Contains).ToList()));
        });
}
