using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Companies;

/// <summary>A company in the public directory or in a seeker's followed list. <c>Id</c> is <c>employers.id</c>, the stable identity (NEW-148): names may repeat.</summary>
public sealed record CompanySummary(int Id, string Name, string? Logo, int OpenJobs, IReadOnlyList<string> Locations);

public sealed record CompanyProfile(int Id, string Name, string? Logo, string? Industry, string? Website, string? Size, string? Address, string? Description, int OpenJobs);

public enum FollowOutcome { Done, NotFound, LimitReached }

/// <summary>"Open" is a public listing: active, not deleted, deadline not passed. A company is public when its account is in good standing.</summary>
public interface ICompanyRepository
{
    /// <summary>Companies with at least one open listing, most listings first.</summary>
    Task<PagedResult<CompanySummary>> ListAsync(string? search, int page, int pageSize, CancellationToken ct);

    /// <summary>Null unless the company is public and has had an approved posting, so unreviewed profiles are never shown.</summary>
    Task<CompanyProfile?> FindAsync(int id, CancellationToken ct);

    Task<PagedResult<Job>> ListOpenJobsAsync(int companyId, int page, int pageSize, CancellationToken ct);

    /// <summary>The seeker's followed companies that are still public, newest follow first.</summary>
    Task<IReadOnlyList<CompanySummary>> ListFollowedAsync(int userId, CancellationToken ct);

    /// <summary>Open listings of every followed company, newest first.</summary>
    Task<PagedResult<Job>> ListFollowedJobsAsync(int userId, int page, int pageSize, CancellationToken ct);

    /// <summary>Following twice is <c>Done</c>.</summary>
    Task<FollowOutcome> FollowAsync(int userId, int companyId, int limit, CancellationToken ct);

    Task UnfollowAsync(int userId, int companyId, CancellationToken ct);
}

/// <summary>The public company directory (NEW-148) and following (NEW-185). Nothing here can list or count a company's followers, and nothing sends mail.</summary>
public sealed class CompanyService(ICompanyRepository companies)
{
    public const int MaxFollowed = 100;

    public Task<PagedResult<CompanySummary>> ListAsync(string? search, int page, int pageSize, CancellationToken ct) =>
        companies.ListAsync(Input.CleanOrNull(search), page, pageSize, ct);

    public Task<CompanyProfile?> FindAsync(int id, CancellationToken ct) => companies.FindAsync(id, ct);

    public Task<PagedResult<Job>> ListOpenJobsAsync(int companyId, int page, int pageSize, CancellationToken ct) => companies.ListOpenJobsAsync(companyId, page, pageSize, ct);

    public Task<IReadOnlyList<CompanySummary>> ListFollowedAsync(int userId, CancellationToken ct) => companies.ListFollowedAsync(userId, ct);

    public Task<PagedResult<Job>> ListFollowedJobsAsync(int userId, int page, int pageSize, CancellationToken ct) => companies.ListFollowedJobsAsync(userId, page, pageSize, ct);

    public Task<FollowOutcome> FollowAsync(int userId, int companyId, CancellationToken ct) => companies.FollowAsync(userId, companyId, MaxFollowed, ct);

    public Task UnfollowAsync(int userId, int companyId, CancellationToken ct) => companies.UnfollowAsync(userId, companyId, ct);
}
