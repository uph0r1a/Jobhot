using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Interviews;
using JobHot.Domain;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class InterviewServiceTests
{
    private const int Employer = 1, Seeker = 2, Stranger = 3, App = 7;

    private sealed class Repo : IInterviewRepository
    {
        public ApplicationStatus Status = ApplicationStatus.Interview;
        public Interview? Current;

        public Task<InterviewContext?> FindAsync(int userId, int applicationId, CancellationToken ct) =>
            Task.FromResult(applicationId == App && userId is Employer or Seeker
                ? new InterviewContext(Employer, userId == Employer, Status, "Kế toán", "Công ty A, B", Current)
                : null);

        public Task<bool> SaveAsync(int applicationId, int employerId, Interview interview, int expectedRevision, CancellationToken ct)
        {
            if ((Current?.Revision ?? 0) != expectedRevision) return Task.FromResult(false);
            Current = interview;
            return Task.FromResult(true);
        }
    }

    private static string At(int days) => DateTime.UtcNow.AddDays(days).ToString("yyyy-MM-dd'T'09:30");

    private static ProposeInterview Proposal(int revision = 0, string zone = "Asia/Ho_Chi_Minh", string? start = null) =>
        new(start ?? At(10), zone, 60, "Phòng 2; link https://example.test/a,b " + new string('ế', 80), revision);

    [Fact]
    public async Task ProposalIsConvertedFromItsTimeZone()
    {
        var repo = new Repo();
        Assert.Null(await new InterviewService(repo).ProposeAsync(Employer, App, Proposal(), default));
        Assert.Equal(2, repo.Current!.StartsAtUtc.Hour);
        Assert.Equal("proposed", repo.Current.Status);
    }

    [Fact]
    public async Task OnlyThePartiesCanActAndOnlyInTheirRole()
    {
        var repo = new Repo();
        var service = new InterviewService(repo);
        Assert.Equal("interview.not_found", (await service.ProposeAsync(Seeker, App, Proposal(), default))!.Code);
        Assert.False((await service.GetAsync(Stranger, App, default)).IsSuccess);
        await service.ProposeAsync(Employer, App, Proposal(), default);
        Assert.Equal("interview.not_found", (await service.RespondAsync(Employer, App, 1, true, default))!.Code);
        Assert.False((await service.CalendarAsync(Stranger, App, default)).IsSuccess);
    }

    [Fact]
    public async Task BadInputAndWrongStageAreRefused()
    {
        var repo = new Repo();
        var service = new InterviewService(repo);
        Assert.Equal("interview.time_zone", (await service.ProposeAsync(Employer, App, Proposal(zone: "Mars/Base"), default))!.Code);
        Assert.Equal("interview.time", (await service.ProposeAsync(Employer, App, Proposal(start: At(-2)), default))!.Code);
        // The second Sunday of March has no 02:30 in New York.
        var march = new DateTime(DateTime.UtcNow.Month >= 3 ? DateTime.UtcNow.Year + 1 : DateTime.UtcNow.Year, 3, 8);
        var gap = march.AddDays((7 - (int)march.DayOfWeek) % 7).ToString("yyyy-MM-dd'T'02:30");
        Assert.Equal("interview.time", (await service.ProposeAsync(Employer, App, Proposal(zone: "America/New_York", start: gap), default))!.Code);
        repo.Status = ApplicationStatus.Rejected;
        Assert.Equal("interview.wrong_stage", (await service.ProposeAsync(Employer, App, Proposal(), default))!.Code);
        Assert.Null(repo.Current);
    }

    [Fact]
    public async Task RescheduleInvalidatesAStaleConfirmation()
    {
        var repo = new Repo();
        var service = new InterviewService(repo);
        await service.ProposeAsync(Employer, App, Proposal(), default);
        Assert.Null(await service.ProposeAsync(Employer, App, Proposal(1, start: At(12)), default));
        Assert.Equal("interview.changed", (await service.RespondAsync(Seeker, App, 1, true, default))!.Code);
        Assert.Null(await service.RespondAsync(Seeker, App, 2, true, default));
        Assert.Equal("confirmed", repo.Current!.Status);
        Assert.Null(await service.RespondAsync(Seeker, App, 3, false, default));
        Assert.Equal("declined", repo.Current!.Status);
    }

    [Fact]
    public async Task CalendarNeedsAConfirmationAndFoldsUtf8()
    {
        var repo = new Repo();
        var service = new InterviewService(repo);
        await service.ProposeAsync(Employer, App, Proposal(), default);
        Assert.False((await service.CalendarAsync(Seeker, App, default)).IsSuccess);
        await service.RespondAsync(Seeker, App, 1, true, default);
        var text = Encoding.UTF8.GetString((await service.CalendarAsync(Seeker, App, default)).Value);
        Assert.True(text.Split("\r\n").All(line => Encoding.UTF8.GetByteCount(line) <= 75));
        var unfolded = text.Replace("\r\n ", "");
        Assert.Contains("T023000Z", unfolded);
        Assert.Contains("Phòng 2\\; link https://example.test/a\\,b", unfolded);
        Assert.Contains("Công ty A\\, B", unfolded);
    }
}
