using JobHot.Application.Jobs;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class JobSearchTests
{
    private static readonly DateTime Now = new(2026, 12, 27, 0, 0, 0, DateTimeKind.Utc);

    private static SearchRow Row(int id, string title = "Kế toán", string location = "Đà Nẵng", long? min = null, long? max = null, string currency = "VND", int age = 0, DateOnly? deadline = null) =>
        new(id, title, "ACME", "Tài chính", location, "Full-time", "Junior", "onsite", null, ["Mô tả thuế"], min, max, currency, Now.AddDays(-age), deadline);

    private static SearchRequest Ask(string? keyword = null, string? location = null, string? salary = null, string? posted = null, string? sort = null, int page = 1, int size = 10, string? company = null) =>
        new(keyword, location, null, null, null, null, null, company, salary, posted, sort, page, size);

    private static IReadOnlyList<int> Ids(SearchRequest ask, params SearchRow[] rows) => JobSearch.Run(rows, ask, [], Now).Ids;

    [Fact]
    public void Words_match_without_accents_in_any_field()
    {
        var row = Row(1);
        Assert.Equal(1, Ids(Ask("ke thue"), row).Count);
        Assert.Equal(1, Ids(Ask(location: "da nang"), row).Count);
        Assert.Equal(0, Ids(Ask("ke toan lai xe"), row).Count);
    }

    [Fact]
    public void Salary_band_needs_a_VND_number_that_overlaps()
    {
        SearchRow[] rows = [Row(1, min: 8_000_000, max: 12_000_000), Row(2, min: 25_000_000), Row(3), Row(4, min: 1000, currency: "USD")];
        Assert.Equal("1", string.Join(",", Ids(Ask(salary: "10-20"), rows)));
        Assert.Equal("2", string.Join(",", Ids(Ask(salary: "50-"), rows)));
        Assert.Equal(4, Ids(Ask(salary: "junk"), rows).Count);
    }

    [Fact]
    public void Sorts_put_missing_values_last_and_featured_leads_only_the_default()
    {
        SearchRow[] rows = [Row(1, age: 1), Row(2, max: 9, deadline: new DateOnly(2027, 1, 5)), Row(3, age: 2, max: 20, deadline: new DateOnly(2027, 1, 2))];
        Assert.Equal("2,1,3", string.Join(",", Ids(Ask(), rows)));
        Assert.Equal("3,2,1", string.Join(",", Ids(Ask(sort: "salary"), rows)));
        Assert.Equal("3,2,1", string.Join(",", Ids(Ask(sort: "deadline"), rows)));
        Assert.Equal(3, JobSearch.Run(rows, Ask(), new[] { 3 }, Now).Ids[0]);
    }

    [Fact]
    public void Pages_count_all_matches_and_facets_count_all_jobs()
    {
        SearchRow[] rows = [Row(1, age: 40), Row(2), Row(3)];
        var hits = JobSearch.Run(rows, Ask(posted: "30", page: 2, size: 1), [], Now);
        Assert.Equal(2, hits.Total);
        Assert.Equal(3, hits.Ids[0]);
        Assert.Equal(3, hits.Facets.Company[0].Count);
        Assert.Equal(0, Ids(Ask(page: int.MaxValue), rows).Count);
        Assert.Equal(0, Ids(Ask(company: "Khác"), rows).Count);
    }
}
