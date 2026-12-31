using JobHot.Application.Abstractions;
using JobHot.Application.Files;
using JobHot.Application.Common;
using JobHot.Application.Seeker;
using JobHot.Domain;

namespace JobHot.Application.Tests;

/// <summary>API-05: applying is idempotent. The unique (job, user) key decides; a lost race is a 409 Conflict, never an error.</summary>
public sealed class SeekerServiceApplyTests
{
    private readonly FakeApplications _applications = new();
    private readonly SeekerService _service;

    public SeekerServiceApplyTests()
    {
        _service = new SeekerService(new ActiveJobs(7), new NoSavedJobs(), _applications, new FakeUsers());
    }

    [Fact]
    public async Task The_first_application_succeeds_and_the_second_is_a_conflict_with_a_stable_code()
    {
        Assert.True((await _service.ApplyAsync(1, 7, CancellationToken.None)).IsSuccess);

        var again = await _service.ApplyAsync(1, 7, CancellationToken.None);

        Assert.False(again.IsSuccess);
        Assert.Equal(ErrorKind.Conflict, again.Error.Kind);
        Assert.Equal("application.duplicate", again.Error.Code);
        Assert.Equal(1, _applications.Count);
    }

    [Fact]
    public async Task Losing_the_race_to_the_unique_key_is_reported_as_a_conflict_not_thrown()
    {
        // HasApplied still says "no" (the other request had not committed yet) but the insert hits the unique key.
        _applications.PretendNobodyHasAppliedYet = true;
        _applications.Seed(1, 7);

        var result = await _service.ApplyAsync(1, 7, CancellationToken.None);

        Assert.Equal(ErrorKind.Conflict, result.Error.Kind);
        Assert.Equal("application.duplicate", result.Error.Code);
    }

    [Fact]
    public async Task Concurrent_double_submits_create_exactly_one_application()
    {
        var results = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Task.Run(() => _service.ApplyAsync(1, 7, CancellationToken.None))));

        Assert.Equal(1, results.Count(r => r.IsSuccess));
        Assert.Equal(7, results.Count(r => !r.IsSuccess && r.Error.Kind == ErrorKind.Conflict));
        Assert.Equal(1, _applications.Count);
    }

    [Fact]
    public async Task Different_users_and_different_jobs_do_not_conflict()
    {
        Assert.True((await _service.ApplyAsync(1, 7, CancellationToken.None)).IsSuccess);
        Assert.True((await _service.ApplyAsync(2, 7, CancellationToken.None)).IsSuccess);
        Assert.Equal(2, _applications.Count);
    }

    [Fact]
    public async Task A_missing_job_id_or_an_unknown_job_is_refused_before_anything_is_written()
    {
        Assert.Equal(ErrorKind.Validation, (await _service.ApplyAsync(1, 0, CancellationToken.None)).Error.Kind);
        Assert.Equal(ErrorKind.NotFound, (await _service.ApplyAsync(1, 99, CancellationToken.None)).Error.Kind);
        Assert.Equal(0, _applications.Count);
    }

    internal sealed class FakeApplications : IApplicationRepository
    {
        private readonly object _gate = new();
        private readonly HashSet<(int User, int Job)> _pairs = [];

        public bool PretendNobodyHasAppliedYet { get; set; }

        public int Count { get { lock (_gate) return _pairs.Count; } }

        public void Seed(int userId, int jobId) { lock (_gate) _pairs.Add((userId, jobId)); }

        public Task<WithdrawOutcome> WithdrawAsync(int userId, int applicationId, DateTime now, CancellationToken ct) => throw new NotSupportedException();
        public Task MarkSeenAsync(int userId, IReadOnlyCollection<int> applicationIds, DateTime now, CancellationToken ct) => throw new NotSupportedException();
        public Task<bool> HasAppliedAsync(int userId, int jobId, CancellationToken ct)
        {
            lock (_gate) return Task.FromResult(!PretendNobodyHasAppliedYet && _pairs.Contains((userId, jobId)));
        }

        // Mirrors the unique key `uq_application (job_id, user_id)`: the set add is atomic, like the database insert.
        public Task<bool> IsMissingRequiredCvAsync(int userId, int jobId, CancellationToken ct) => Task.FromResult(false);
        public Task<bool> TryCreateAsync(int userId, int jobId, CancellationToken ct, string? coverLetter = null)
        {
            lock (_gate) return Task.FromResult(_pairs.Add((userId, jobId)));
        }

        public Task<IReadOnlyList<AppliedJob>> ListForUserAsync(int userId, CancellationToken ct) => throw new NotSupportedException();

        public Task<PagedResult<AppliedJob>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct) => throw new NotSupportedException();
    }

    internal sealed class ActiveJobs(int activeId) : IJobRepository
    {
        public Task<bool> ExistsActiveAsync(int id, CancellationToken ct) => Task.FromResult(id == activeId);

        public Task<Job?> FindForSeoAsync(int id, CancellationToken ct) => throw new NotSupportedException();
        public Task<IReadOnlyList<SitemapJob>> ListSitemapJobsAsync(int limit, CancellationToken ct) => throw new NotSupportedException();
        public Task<PagedResult<Job>> SearchActiveAsync(JobSearchCriteria criteria, CancellationToken ct) => throw new NotSupportedException();

        public Task<Job?> FindActiveAsync(int id, CancellationToken ct) => throw new NotSupportedException();

        public Task<IReadOnlyList<RelatedJob>> GetRelatedAsync(Job job, CancellationToken ct) => throw new NotSupportedException();

        public Task<SiteStats> GetStatsAsync(CancellationToken ct) => throw new NotSupportedException();

        public Task<IReadOnlyList<Job>> ListRecommendedAsync(int userId, string? industry, int limit, CancellationToken ct) => throw new NotSupportedException();
    }

    internal sealed class NoSavedJobs : ISavedJobRepository
    {
        public Task<bool> IsSavedAsync(int userId, int jobId, CancellationToken ct) => throw new NotSupportedException();

        public Task SaveAsync(int userId, int jobId, CancellationToken ct) => throw new NotSupportedException();

        public Task RemoveAsync(int userId, int jobId, CancellationToken ct) => throw new NotSupportedException();

        public Task<IReadOnlyList<SavedJob>> ListAsync(int userId, CancellationToken ct) => throw new NotSupportedException();

        public Task<PagedResult<SavedJob>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct, int? listId = null) => throw new NotSupportedException();
    }
}
