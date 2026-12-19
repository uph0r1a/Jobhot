using JobHot.Application.Abstractions;
using JobHot.Domain;
using JobHot.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Tests;

/// <summary>
/// BUG-18 / API-03: a job past its deadline (end of day in Vietnam, UTC+7) is no longer open for applications and no longer listed.
/// Runs against a real, seeded MariaDB (`bash scripts/reset-db.sh`) when JOBHOT_TEST_DB holds a connection string; without it the
/// test returns at once (xUnit 2 cannot skip at run time), so CI must set the variable for the check to count. Everything it changes is rolled back.
/// </summary>
public sealed class JobDeadlineTests
{
    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    [Fact]
    public async Task A_job_is_open_through_the_end_of_its_deadline_day_in_Vietnam_and_closed_after()
    {
        var connection = Environment.GetEnvironmentVariable("JOBHOT_TEST_DB");
        if (string.IsNullOrWhiteSpace(connection)) return;

        var options = new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(connection, ServerVersion.AutoDetect(connection)).Options;
        await using var db = new JobHotDbContext(options);
        await using var tx = await db.Database.BeginTransactionAsync();

        var id = await db.Jobs.Where(j => j.Status == JobStatus.Active && j.DeletedAt == null).Select(j => j.Id).FirstAsync();
        await db.Jobs.Where(j => j.Id == id).ExecuteUpdateAsync(s => s.SetProperty(j => j.Deadline, new DateOnly(2030, 3, 10)));

        // 16:59 UTC on 10 March is 23:59 in Vietnam: still open. 17:00 UTC is 00:00 on 11 March there: closed.
        var lastMinute = new EfJobRepository(db, new FixedClock(new DateTimeOffset(2030, 3, 10, 16, 59, 0, TimeSpan.Zero)));
        var afterwards = new EfJobRepository(db, new FixedClock(new DateTimeOffset(2030, 3, 10, 17, 0, 0, TimeSpan.Zero)));
        var all = new JobSearchCriteria(null, null, null, null, null, 1, 100);

        Assert.True(await lastMinute.ExistsActiveAsync(id, default));
        Assert.Contains((await lastMinute.SearchActiveAsync(all, default)).Items, j => j.Id == id);

        Assert.False(await afterwards.ExistsActiveAsync(id, default));
        Assert.DoesNotContain((await afterwards.SearchActiveAsync(all, default)).Items, j => j.Id == id);

        await tx.RollbackAsync();
    }
}
