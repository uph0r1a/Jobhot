using JobHot.Application.Notifications;
using JobHot.Application.Reminders;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class ReminderServiceTests
{
    [Fact]
    public async Task A_deadline_counts_days_in_Vietnam_and_is_sent_once()
    {
        var fake = new Fake();
        // 18:00 UTC on the 1st is already the 2nd in Vietnam, so the 3rd is one day away.
        var service = new ReminderService(fake, null!, fake, new At(new DateTimeOffset(2026, 3, 1, 18, 0, 0, TimeSpan.Zero)));
        fake.Claim = false;

        Assert.Equal(0, await service.RunAsync(default));
        Assert.Equal((new DateOnly(2026, 3, 3).DayNumber * 10) + 1, fake.Bucket);
    }

    private sealed class At(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private sealed class Fake : IReminderRepository, IReminderMailer
    {
        public bool Claim { get; set; }
        public int Bucket { get; private set; }
        public Task<IReadOnlyList<ReminderDue>> DeadlinesAsync(DateOnly from, DateOnly to, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<ReminderDue>>([new ReminderDue(1, "a@b.test", 2, "Dev", new DateOnly(2026, 3, 3))]);
        public Task<IReadOnlyList<ReminderDue>> StaleApplicationsAsync(DateTime appliedBefore, CancellationToken ct) => Task.FromResult<IReadOnlyList<ReminderDue>>([]);
        public Task<bool> TryClaimAsync(string kind, int refId, int userId, int bucket, DateTime now, CancellationToken ct) { Bucket = bucket; return Task.FromResult(Claim); }
        public Task<ReminderPreferences> GetPreferencesAsync(int userId, CancellationToken ct) => Task.FromResult(new ReminderPreferences(true, true));
        public Task SavePreferencesAsync(int userId, ReminderPreferences preferences, CancellationToken ct) => Task.CompletedTask;
        public Task SendAsync(string toEmail, string kind, string jobTitle, int days, CancellationToken ct) => Task.CompletedTask;
    }
}
