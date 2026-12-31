using JobHot.Application.Abstractions;
using JobHot.Application.Admin;
using Xunit;

namespace JobHot.Application.Tests;

/// <summary>NEW-31: every administrator action that ends a posting tells the people who applied to it.</summary>
public sealed class ClosedJobNoticeTests
{
    private readonly FakeAdmin _repo = new();
    private readonly RecordingNotifier _notifier = new();
    private readonly AdminService _service;

    public ClosedJobNoticeTests() =>
        _service = new AdminService(_repo, new FakeAudit(), new FakeClock(new DateTimeOffset(2026, 6, 1, 0, 0, 0, TimeSpan.Zero)), new FakeEmail(), _notifier);

    [Fact]
    public async Task Deleting_rejecting_and_closing_each_report_the_posting()
    {
        await _service.DeleteJobAsync(1, 3, default);
        await _service.RejectJobAsync(1, 4, "Thiếu mức lương", default);
        await _service.UpdateJobAsync(1, 5, new UpdateAdminJobCommand("closed", null, null, null, null), default);

        Assert.Equal([3, 4, 5], _notifier.Closed);
    }

    [Fact]
    public async Task Other_edits_and_refused_actions_report_nothing()
    {
        await _service.UpdateJobAsync(1, 5, new UpdateAdminJobCommand("active", null, null, null, null), default);
        await _service.UpdateJobAsync(1, 5, new UpdateAdminJobCommand(null, "Tiêu đề mới", null, null, null), default);
        _repo.Outcome = AdminOutcome.NotFound;
        await _service.DeleteJobAsync(1, 3, default);
        await _service.UpdateJobAsync(1, 3, new UpdateAdminJobCommand("closed", null, null, null, null), default);

        Assert.Empty(_notifier.Closed);
    }

    [Fact]
    public async Task Deleting_an_employer_reports_the_postings_that_were_open()
    {
        _notifier.LiveJobs = [8, 9];
        _repo.Outcome = AdminOutcome.ProtectedAccount;
        await _service.DeleteUserAsync(1, 2, default);
        Assert.Empty(_notifier.Closed);

        _repo.Outcome = AdminOutcome.Done;
        await _service.DeleteUserAsync(1, 2, default);

        Assert.Equal([8, 9], _notifier.Closed);
    }
}
