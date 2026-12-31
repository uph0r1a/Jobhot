using JobHot.Application.Notifications;
using JobHot.Domain;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class NotificationServiceTests
{
    private readonly Repo _repo = new();
    private readonly FakeEmail _email = new();
    private readonly NotificationService _service;

    public NotificationServiceTests() => _service = new NotificationService(_repo, _email, TimeProvider.System);

    [Fact]
    public async Task A_received_application_tells_both_sides_and_mails_the_applicant()
    {
        _repo.Application = new ApplicationNotice(9, 3, "seeker@jobhot.test", "Dev", "ACME", 2);

        await _service.ApplicationReceivedAsync(3, 1);

        Assert.Equal([(3, "application.received"), (2, "application.new")], _repo.Added.Select(n => (n.UserId, n.Kind)));
        Assert.Equal(("seeker@jobhot.test", "Dev"), Assert.Single(_email.ReceivedMails));
    }

    [Fact]
    public async Task An_application_without_a_live_employer_tells_only_the_applicant()
    {
        _repo.Application = new ApplicationNotice(9, 3, "seeker@jobhot.test", "Dev", "ACME", null);

        await _service.ApplicationReceivedAsync(3, 1);

        Assert.Equal(3, Assert.Single(_repo.Added).UserId);
    }

    [Fact]
    public async Task Nothing_is_sent_when_there_is_nobody_to_tell()
    {
        await _service.ApplicationReceivedAsync(3, 1);
        await _service.ApplicationStatusAsync(9, ApplicationStatus.Interview);
        await _service.JobApprovedAsync(1);

        Assert.Empty(_repo.Added);
        Assert.Empty(_email.ReceivedMails);
    }

    [Fact]
    public async Task A_rejection_carries_the_reason_cut_to_fit_without_splitting_a_character()
    {
        _repo.Job = new JobNotice(2, "Dev");

        await _service.JobRejectedAsync(1, new string('a', NotificationService.MaxDetail - 1) + "\U0001F600");

        var row = Assert.Single(_repo.Added);
        Assert.Equal((2, "job.rejected", "Dev", 1), (row.UserId, row.Kind, row.Subject, row.RefId));
        Assert.Equal(NotificationService.MaxDetail - 1, row.Detail!.Length);
    }

    [Fact]
    public async Task A_closed_job_tells_each_waiting_applicant_and_sends_no_mail()
    {
        _repo.Waiting = [new ApplicationNotice(9, 3, "a@jobhot.test", "Dev", "ACME", null), new ApplicationNotice(10, 4, "b@jobhot.test", "Dev", "ACME", null)];

        await _service.JobClosedAsync(1);

        Assert.Equal([(3, "job.closed", "Dev", "ACME", 9), (4, "job.closed", "Dev", "ACME", 10)],
            _repo.Added.Select(n => (n.UserId, n.Kind, n.Subject!, n.Detail!, n.RefId!.Value)));
        Assert.Empty(_email.ReceivedMails);
    }

    [Fact]
    public async Task A_closed_job_with_nobody_waiting_stores_nothing()
    {
        await _service.JobClosedAsync(1);

        Assert.Equal(0, _repo.AddCalls);
    }

    [Fact]
    public async Task An_empty_list_marks_nothing_and_no_list_marks_everything()
    {
        await _service.MarkReadAsync(3, [], default);
        Assert.Equal(0, _repo.ReadCalls);

        await _service.MarkReadAsync(3, null, default);
        Assert.Equal(1, _repo.ReadCalls);
    }

    private sealed class Repo : INotificationRepository
    {
        public List<NewNotification> Added { get; } = [];
        public ApplicationNotice? Application { get; set; }
        public JobNotice? Job { get; set; }
        public int ReadCalls { get; private set; }
        public int AddCalls { get; private set; }
        public IReadOnlyList<ApplicationNotice> Waiting { get; set; } = [];

        public Task AddAsync(IReadOnlyList<NewNotification> notifications) { AddCalls++; Added.AddRange(notifications); return Task.CompletedTask; }
        public Task<IReadOnlyList<ApplicationNotice>> FindUntoldOfClosedJobAsync(int jobId) => Task.FromResult(Waiting);
        public Task<IReadOnlyList<int>> FindLiveJobIdsAsync(int employerUserId) => Task.FromResult<IReadOnlyList<int>>([]);
        public Task<ApplicationNotice?> FindApplicationAsync(int userId, int jobId) => Task.FromResult(Application);
        public Task<int?> FindApplicantIdAsync(int applicationId) => Task.FromResult(Application?.ApplicantId);
        public Task<string?> FindJobTitleAsync(int applicationId) => Task.FromResult(Application?.JobTitle);
        public Task<JobNotice?> FindJobAsync(int jobId) => Task.FromResult(Job);
        public Task<NotificationPage> ListAsync(int userId, int page, int pageSize, CancellationToken ct) => Task.FromResult(new NotificationPage([], 0, 0));
        public Task MarkReadAsync(int userId, IReadOnlyList<int>? ids, DateTime now, CancellationToken ct) { ReadCalls++; return Task.CompletedTask; }
        public Task MarkStatusReadAsync(int userId, IReadOnlyList<int> applicationIds, DateTime now, CancellationToken ct) => Task.CompletedTask;
    }
}
