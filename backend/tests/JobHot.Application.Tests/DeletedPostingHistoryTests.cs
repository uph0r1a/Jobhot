using JobHot.Application.Abstractions;
using JobHot.Application.Interviews;
using JobHot.Application.Maintenance;
using JobHot.Domain;
using Xunit;

namespace JobHot.Application.Tests;

/// <summary>NEW-236: a deleted posting leaves its history readable, and a deadline closure is announced like any other.</summary>
public sealed class DeletedPostingHistoryTests
{
    private const int Employer = 1, Seeker = 2, App = 7;

    private sealed class Removed : IInterviewRepository
    {
        public int Saves;

        public Task<InterviewContext?> FindAsync(int userId, int applicationId, CancellationToken ct) => Task.FromResult<InterviewContext?>(
            new InterviewContext(Employer, userId == Employer, ApplicationStatus.Interview, "Kế toán", "Công ty A",
                new Interview(new DateTime(2099, 1, 1, 2, 0, 0, DateTimeKind.Utc), "Asia/Ho_Chi_Minh", 60, "Phòng 3", "confirmed", 2), PostingRemoved: true));

        public Task<bool> SaveAsync(int applicationId, int employerId, Interview interview, int expectedRevision, CancellationToken ct)
        {
            Saves++;
            return Task.FromResult(true);
        }
    }

    [Fact]
    public async Task The_interview_is_still_shown_but_cannot_be_changed_or_exported()
    {
        var repository = new Removed();
        var service = new InterviewService(repository);

        var view = (await service.GetAsync(Seeker, App, default)).Value;
        Assert.True(view.PostingRemoved);
        Assert.False(view.Open);
        Assert.Equal("Phòng 3", view.Interview!.Details);

        var propose = await service.ProposeAsync(Employer, App, new ProposeInterview("2099-01-02T09:00", "Asia/Ho_Chi_Minh", 60, "", 2), default);
        var respond = await service.RespondAsync(Seeker, App, 2, false, default);
        Assert.Equal("interview.posting_removed", propose!.Code);
        Assert.Equal("interview.posting_removed", respond!.Code);
        Assert.False((await service.CalendarAsync(Seeker, App, default)).IsSuccess);
        Assert.Equal(0, repository.Saves);
    }

    private sealed class Due : IMaintenanceRepository
    {
        public Task<IReadOnlyList<int>> CloseExpiredJobsAsync(DateOnly today, CancellationToken ct) => Task.FromResult<IReadOnlyList<int>>([4, 9]);
        public Task<int> DeleteDeadPasswordResetsAsync(DateTime createdBefore, DateTime now, CancellationToken ct) => Task.FromResult(0);
        public Task<int> DeleteEndedSessionsAsync(DateTime now, CancellationToken ct) => Task.FromResult(0);
        public Task<int> DeleteExpiredEmailChangesAsync(DateTime now, CancellationToken ct) => Task.FromResult(0);
    }

    [Fact]
    public async Task A_posting_closed_at_its_deadline_is_announced()
    {
        var notifier = new RecordingNotifier();

        var report = await new MaintenanceService(new Due(), TimeProvider.System, notifier).RunAsync(default);

        Assert.Equal(2, report.JobsClosed);
        Assert.Equal([4, 9], notifier.Closed);
    }
}
