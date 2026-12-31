using JobHot.Application.Abstractions;
using JobHot.Application.Admin;
using JobHot.Domain;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class ModerationServiceTests
{
    private sealed class Fake : IModerationRepository, IAuditLog
    {
        public readonly List<string> Audit = [];
        public string? Saved;
        public Task<bool> AddReportAsync(int userId, int jobId, string reason, DateTime now, CancellationToken ct) { Saved = reason; return Task.FromResult(jobId == 1); }
        public Task<PagedResult<JobReport>> ListReportsAsync(int page, int pageSize, CancellationToken ct) => Task.FromResult(new PagedResult<JobReport>([], 0));
        public Task<int?> ResolveAsync(int reportId, DateTime now, CancellationToken ct) => Task.FromResult<int?>(reportId == 1 ? 9 : null);
        public Task<IReadOnlyList<DateTime>> ApplicationTimesSinceAsync(DateTime since, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<DateTime>>([new DateTime(2026, 12, 26, 18, 0, 0, DateTimeKind.Utc)]);
        public Task<IReadOnlyList<CategoryCount>> TopCategoriesAsync(int limit, CancellationToken ct) => Task.FromResult<IReadOnlyList<CategoryCount>>([]);
        public Task RecordAsync(AuditEntry entry, CancellationToken ct) { Audit.Add(entry.Action); return Task.CompletedTask; }
        public Task<PagedResult<AuditRow>> ListAsync(AuditQuery query, CancellationToken ct) => throw new NotSupportedException();
    }

    private sealed class Clock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(2026, 12, 27, 3, 0, 0, TimeSpan.Zero);
    }

    [Fact]
    public async Task A_report_needs_a_reason_and_a_public_job()
    {
        var fake = new Fake();
        var service = new ModerationService(fake, fake, new Clock());
        Assert.NotNull(await service.ReportAsync(2, 1, "  ", default));
        Assert.NotNull(await service.ReportAsync(2, 1, new string('a', 501), default));
        Assert.NotNull(await service.ReportAsync(2, 8, "lừa đảo", default));
        Assert.Null(await service.ReportAsync(2, 1, " lừa đảo ", default));
        Assert.Equal("lừa đảo", fake.Saved);
    }

    [Fact]
    public async Task Dismissing_is_audited_once_and_days_follow_Vietnam_time()
    {
        var fake = new Fake();
        var service = new ModerationService(fake, fake, new Clock());
        Assert.Null(await service.DismissAsync(1, 1, default));
        Assert.NotNull(await service.DismissAsync(1, 2, default));
        Assert.Equal(1, fake.Audit.Count);
        var days = (await service.InsightsAsync(default)).ApplicationsPerDay;
        Assert.Equal(30, days.Count);
        Assert.Equal("2026-12-27", days[^1].Day);
        Assert.Equal(1, days[^1].Count);
    }
}
