using JobHot.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Tests;

public sealed class MessageTests
{
    // Run against scripts/reset-db.sh's seed. No messages survive the transaction.
    [Fact]
    public async Task Only_the_applicant_and_job_owner_can_exchange_messages_and_read_receipts()
    {
        var connection = Environment.GetEnvironmentVariable("JOBHOT_TEST_DB");
        if (string.IsNullOrWhiteSpace(connection)) return;
        var options = new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(connection, ServerVersion.AutoDetect(connection)).Options;
        await using var db = new JobHotDbContext(options);
        await using var tx = await db.Database.BeginTransactionAsync();
        var inbox = new EfMessageRepository(db);
        var ct = CancellationToken.None;
        const int application = 1, employer = 4, applicant = 6, other = 7;
        Assert.True(await inbox.SendAsync(applicant, application, "Chào bạn 👋", ct));
        Assert.Null(await inbox.HistoryAsync(other, application, null, ct));
        Assert.False(await inbox.SendAsync(other, application, "Not my job", ct));
        Assert.False(await inbox.ReadAsync(other, application, int.MaxValue, ct));
        Assert.DoesNotContain(await inbox.ListAsync(other, ct), c => c.Id == application);
        var thread = (await inbox.ListAsync(employer, ct)).Single(c => c.Id == application);
        Assert.Equal(1, thread.Unread);
        Assert.Equal("Chào bạn 👋", thread.Preview);
        var first = Assert.Single((await inbox.HistoryAsync(employer, application, null, ct))!);
        Assert.False(first.Mine);
        Assert.True(await inbox.ReadAsync(employer, application, first.Id, ct));
        Assert.True(await inbox.SendAsync(employer, application, "Hello!", ct));
        var history = (await inbox.HistoryAsync(applicant, application, null, ct))!;
        Assert.True(history[1].Mine && history[1].Seen);
        Assert.False(history[0].Mine || history[0].Seen);
        Assert.Equal(first.Id, Assert.Single((await inbox.HistoryAsync(applicant, application, history[0].Id, ct))!).Id);
        await tx.RollbackAsync();
    }
}
