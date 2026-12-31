using JobHot.Application.Abstractions;
using JobHot.Application.Files;
using JobHot.Application.Seeker;
using JobHot.Domain;

namespace JobHot.Application.Tests;

/// <summary>GET /me/recommended-jobs (BUG-14): the seeker's industry decides the order, the limit is clamped, nothing breaks without a profile.</summary>
public sealed class SeekerServiceRecommendedTests
{
    private readonly FakeUsers _users = new();
    private readonly CapturingJobs _jobs = new();
    private readonly SeekerService _service;

    public SeekerServiceRecommendedTests()
    {
        _service = new SeekerService(_jobs, new NoSaved(), new NoApplications(), _users);
    }

    private void AddSeeker(int id, string? industry) =>
        _users.Users.Add(new User(id, "Ứng viên", $"u{id}@jobhot.test", "hash", UserRole.User, UserStatus.Active, industry, null, null));

    [Fact]
    public async Task The_seekers_industry_is_passed_on_trimmed()
    {
        AddSeeker(1, "  Marketing ");

        await _service.ListRecommendedAsync(1, null, CancellationToken.None);

        Assert.Equal("Marketing", _jobs.Industry);
        Assert.Equal(1, _jobs.UserId);
    }

    [Fact]
    public async Task A_seeker_without_an_industry_still_gets_the_newest_jobs()
    {
        AddSeeker(2, null);

        var jobs = await _service.ListRecommendedAsync(2, null, CancellationToken.None);

        Assert.Null(_jobs.Industry);
        Assert.Single(jobs);
    }

    [Fact]
    public async Task An_unknown_profile_is_not_an_error()
    {
        await _service.ListRecommendedAsync(99, null, CancellationToken.None);

        Assert.Null(_jobs.Industry);
    }

    [Theory]
    [InlineData(null, SeekerService.DefaultRecommended)]
    [InlineData(0, 1)]
    [InlineData(-5, 1)]
    [InlineData(3, 3)]
    [InlineData(500, SeekerService.MaxRecommended)]
    public async Task The_limit_is_clamped(int? asked, int expected)
    {
        AddSeeker(1, null);

        await _service.ListRecommendedAsync(1, asked, CancellationToken.None);

        Assert.Equal(expected, _jobs.Limit);
    }

    private sealed class CapturingJobs : IJobRepository
    {
        public int UserId { get; private set; }

        public string? Industry { get; private set; }

        public int Limit { get; private set; }

        public Task<IReadOnlyList<Job>> ListRecommendedAsync(int userId, string? industry, int limit, CancellationToken ct)
        {
            (UserId, Industry, Limit) = (userId, industry, limit);
            var job = new Job(5, null, null, "Dev", "ACME", null, "Hà Nội", "Toàn thời gian", "Junior", null, "mô tả", null, null, null, null, null, null, null, null, null, null, null, 0, null, JobStatus.Active, DateTime.UtcNow, null, null);
            return Task.FromResult<IReadOnlyList<Job>>([job]);
        }

        public Task<PagedResult<Job>> SearchActiveAsync(JobSearchCriteria criteria, CancellationToken ct) => throw new NotSupportedException();

        public Task<Job?> FindActiveAsync(int id, CancellationToken ct) => throw new NotSupportedException();

        public Task<IReadOnlyList<RelatedJob>> GetRelatedAsync(Job job, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> ExistsActiveAsync(int id, CancellationToken ct) => throw new NotSupportedException();

        public Task<SiteStats> GetStatsAsync(CancellationToken ct) => throw new NotSupportedException();

        public Task<Job?> FindForSeoAsync(int id, CancellationToken ct) => throw new NotSupportedException();

        public Task<IReadOnlyList<SitemapJob>> ListSitemapJobsAsync(int limit, CancellationToken ct) => throw new NotSupportedException();
    }

    private sealed class NoSaved : ISavedJobRepository
    {
        public Task<bool> IsSavedAsync(int userId, int jobId, CancellationToken ct) => throw new NotSupportedException();

        public Task SaveAsync(int userId, int jobId, CancellationToken ct) => throw new NotSupportedException();

        public Task RemoveAsync(int userId, int jobId, CancellationToken ct) => throw new NotSupportedException();

        public Task<IReadOnlyList<SavedJob>> ListAsync(int userId, CancellationToken ct) => throw new NotSupportedException();

        public Task<PagedResult<SavedJob>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct, int? listId = null) => throw new NotSupportedException();
    }

    private sealed class NoApplications : IApplicationRepository
    {
        public Task<WithdrawOutcome> WithdrawAsync(int userId, int applicationId, DateTime now, CancellationToken ct) => throw new NotSupportedException();
        public Task MarkSeenAsync(int userId, IReadOnlyCollection<int> applicationIds, DateTime now, CancellationToken ct) => throw new NotSupportedException();
        public Task<bool> HasAppliedAsync(int userId, int jobId, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> IsMissingRequiredCvAsync(int userId, int jobId, CancellationToken ct) => Task.FromResult(false);
        public Task<bool> TryCreateAsync(int userId, int jobId, CancellationToken ct, string? coverLetter = null) => throw new NotSupportedException();

        public Task<IReadOnlyList<AppliedJob>> ListForUserAsync(int userId, CancellationToken ct) => throw new NotSupportedException();

        public Task<PagedResult<AppliedJob>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct) => throw new NotSupportedException();
    }
}
