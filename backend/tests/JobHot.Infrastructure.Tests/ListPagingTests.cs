using JobHot.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Tests;

/// <summary>
/// API-01 on a real MariaDB: the five lists that used to be unbounded (public categories, admin categories, a person's saved jobs and applications, the inbox) page
/// through the production repositories. Walking every page gives exactly the old unpaged list in the same order, the total is the full count, and a page past the
/// end is empty. Needs the scratch database from <c>scripts/reset-db.sh</c> in <c>JOBHOT_TEST_DB</c> and returns early when it is unset, like
/// <see cref="RedesignedMappingsTests"/>. Read-only.
/// </summary>
public sealed class ListPagingTests
{
    private static JobHotDbContext? Open()
    {
        var connection = Environment.GetEnvironmentVariable("JOBHOT_TEST_DB");
        if (string.IsNullOrWhiteSpace(connection)) return null;
        var options = new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(connection, ServerVersion.AutoDetect(connection)).Options;
        return new JobHotDbContext(options);
    }

    /// <summary>Every page of size <paramref name="size"/>, concatenated; also checks the total and that the page after the last is empty.</summary>
    private static async Task<List<T>> WalkAsync<T>(Func<int, int, Task<(IReadOnlyList<T> Items, int Total)>> page, int size)
    {
        var all = new List<T>();
        var number = 1;
        int total;
        do
        {
            var (items, count) = await page(number, size);
            total = count;
            Assert.True(items.Count <= size);
            all.AddRange(items);
            number++;
        }
        while (all.Count < total && number < 1_000);

        Assert.Equal(total, all.Count);
        var beyond = await page(number, size);
        Assert.Empty(beyond.Items);
        Assert.Equal(total, beyond.Total);
        return all;
    }

    [Fact]
    public async Task The_public_and_admin_category_lists_page_to_the_same_rows_as_the_old_lists()
    {
        await using var db = Open();
        if (db is null) return;
        var ct = CancellationToken.None;
        var publicCategories = new EfCategoryRepository(db);
        var adminCategories = new EfAdminRepository(db);

        var publicAll = await publicCategories.ListWithActiveCountsAsync(ct);
        var publicPaged = await WalkAsync(async (page, size) => { var r = await publicCategories.ListPageAsync(page, size, ct); return (r.Items, r.Total); }, 5);
        Assert.Equal(publicAll, publicPaged);
        Assert.True(publicAll.Count > 5, "the seed has more categories than one page of five, so this walks several pages");

        var adminAll = await adminCategories.ListCategoriesAsync(ct);
        var adminPaged = await WalkAsync(async (page, size) => { var r = await adminCategories.ListCategoriesPageAsync(page, size, null, null, ct); return (r.Items, r.Total); }, 5);
        Assert.Equal(adminAll, adminPaged);

        var first = await publicCategories.ListPageAsync(1, 100, ct);
        Assert.Equal(publicAll.Count, first.Total);
        Assert.Equal(publicAll, first.Items);
    }

    [Fact]
    public async Task Saved_jobs_applications_and_the_inbox_page_to_the_same_rows_as_the_old_lists()
    {
        await using var db = Open();
        if (db is null) return;
        var ct = CancellationToken.None;
        var saved = new EfSavedJobRepository(db);
        var applications = new EfApplicationRepository(db);
        var inbox = new EfMessageRepository(db);

        // User 6 is the seeded job seeker, user 4 the employer of company 1 (see RedesignedMappingsTests).
        var savedAll = await saved.ListAsync(6, ct);
        Assert.Equal(savedAll, await WalkAsync(async (page, size) => { var r = await saved.ListPageAsync(6, page, size, ct); return (r.Items, r.Total); }, 1));

        var appliedAll = await applications.ListForUserAsync(6, ct);
        Assert.Equal(appliedAll, await WalkAsync(async (page, size) => { var r = await applications.ListPageAsync(6, page, size, ct); return (r.Items, r.Total); }, 1));

        foreach (var userId in new[] { 6, 4 })
        {
            var inboxAll = await inbox.ListAsync(userId, ct);
            Assert.Equal(inboxAll, await WalkAsync(async (page, size) => { var r = await inbox.ListPageAsync(userId, page, size, ct); return (r.Items, r.Total); }, 2));
        }
    }
}
