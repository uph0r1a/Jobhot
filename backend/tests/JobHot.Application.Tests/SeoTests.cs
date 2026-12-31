using System.Text.Json.Nodes;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Application.Seo;
using JobHot.Domain;

namespace JobHot.Application.Tests;

public sealed class SeoTests
{
    [Fact]
    public void Address_and_structured_data_match_the_front_end()
    {
        var folder = new DirectoryInfo(AppContext.BaseDirectory);
        while (folder is not null && !File.Exists(Path.Combine(folder.FullName, "contract", "seo-cases.json"))) folder = folder.Parent;
        Assert.NotNull(folder);

        foreach (var c in JsonNode.Parse(File.ReadAllText(Path.Combine(folder.FullName, "contract", "seo-cases.json")))!.AsArray())
        {
            var j = c!["job"]!;
            string? S(string key) => (string?)j[key];
            var job = new Job((int)j["id"]!, null, null, S("title")!, S("company")!, S("logo"), S("location")!, S("work_type")!, "x", S("salary"), S("description"), S("requirements"),
                S("benefits"), S("responsibilities"), null, null, S("experience"), S("company_website"), null, null, null, null, null,
                S("deadline") is { } d ? DateOnly.Parse(d, System.Globalization.CultureInfo.InvariantCulture) : null, JobStatus.Active,
                S("created_at") is { } t ? DateTime.Parse(t, System.Globalization.CultureInfo.InvariantCulture) : null, S("category_name"), null);
            var path = JobAddress.Path(job.Id, job.Title);
            Assert.Equal((string?)c["path"], path);
            var ld = JobPosting.Build(job, "https://jobhot.vn" + path);
            Assert.True(JsonNode.DeepEquals(ld, c["ld"]), ld.ToJsonString());
        }
    }

    [Theory]
    [InlineData(1, 200)]
    [InlineData(2, 410)]
    [InlineData(3, 410)]
    [InlineData(4, 404)]
    [InlineData(5, 404)]
    [InlineData(99, 404)]
    public async Task Job_page_status_follows_the_job(int id, int status)
    {
        var page = await new SeoService(new Repo(), TimeProvider.System).JobPageAsync(id, "https://jobhot.vn", CancellationToken.None);
        Assert.Equal(status, page.Status);
    }

    [Fact]
    public async Task Job_page_carries_the_preview_image()
    {
        var page = await new SeoService(new Repo(), TimeProvider.System).JobPageAsync(1, "https://jobhot.vn", CancellationToken.None);
        Assert.Contains("<meta property=\"og:image\" content=\"https://jobhot.vn/og-image.png\">", page.Html, StringComparison.Ordinal);
        Assert.Contains("summary_large_image", page.Html, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Job_text_cannot_add_markup()
    {
        var page = await new SeoService(new Repo(), TimeProvider.System).JobPageAsync(1, "https://jobhot.vn", CancellationToken.None);
        Assert.DoesNotContain("<script>alert", page.Html, StringComparison.Ordinal);
        Assert.Equal(2, page.Html.Split("</script>").Length);
    }

    private sealed class Repo : IJobRepository
    {
        static Job J(int id, JobStatus s, int? days) => new(id, null, null, "Kỹ sư", "A & B", null, "Huế", "Full-time", "x", null,
            "</script><script>alert(1)</script> \"q\" & < " + new string('a', 100_000), null, null, null, null, null, null, null, null, null, null, null, null,
            days is { } n ? DateOnly.FromDateTime(DateTime.UtcNow.AddDays(n)) : null, s, DateTime.UtcNow, null, null);
        readonly Job[] all = [J(1, JobStatus.Active, 5), J(2, JobStatus.Closed, null), J(3, JobStatus.Active, -3), J(4, JobStatus.Pending, null), J(5, JobStatus.Rejected, null)];
        public Task<Job?> FindForSeoAsync(int id, CancellationToken ct) => Task.FromResult(all.FirstOrDefault(j => j.Id == id));
        public Task<IReadOnlyList<SitemapJob>> ListSitemapJobsAsync(int limit, CancellationToken ct) => Task.FromResult<IReadOnlyList<SitemapJob>>([new(1, "Kỹ sư", DateTime.UtcNow)]);
        public Task<PagedResult<Job>> SearchActiveAsync(JobSearchCriteria c, CancellationToken ct) => throw new NotSupportedException();
        public Task<Job?> FindActiveAsync(int id, CancellationToken ct) => throw new NotSupportedException();
        public Task<IReadOnlyList<RelatedJob>> GetRelatedAsync(Job job, CancellationToken ct) => throw new NotSupportedException();
        public Task<bool> ExistsActiveAsync(int id, CancellationToken ct) => throw new NotSupportedException();
        public Task<SiteStats> GetStatsAsync(CancellationToken ct) => throw new NotSupportedException();
        public Task<IReadOnlyList<Job>> ListRecommendedAsync(int userId, string? industry, int limit, CancellationToken ct) => throw new NotSupportedException();
    }
}
