using JobHot.Application.Abstractions;
using JobHot.Application.Companies;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfCompanyRepository(JobHotDbContext db, TimeProvider clock) : ICompanyRepository
{
    private IQueryable<JobEntity> OpenJobs()
    {
        var today = JobCalendar.Today(clock);
        return db.Jobs.AsNoTracking().Where(j => j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today));
    }

    private IQueryable<EmployerEntity> PublicEmployers() =>
        db.Employers.AsNoTracking().Where(e => db.Users.Any(u => u.Id == e.UserId && u.DeletedAt == null && u.Status == UserStatus.Active));

    public async Task<PagedResult<CompanySummary>> ListAsync(string? search, int page, int pageSize, CancellationToken ct)
    {
        var open = OpenJobs();
        var employers = PublicEmployers().Where(e => open.Any(j => j.CompanyId == e.Id));
        if (search is not null)
        {
            var pattern = EfHelpers.ContainsPattern(search);
            employers = employers.Where(e => EF.Functions.Like(EF.Functions.Collate(e.Name!, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter)
                || open.Any(j => j.CompanyId == e.Id && EF.Functions.Like(EF.Functions.Collate(j.Company, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter)));
        }

        var total = await employers.CountAsync(ct);
        var ids = await employers.OrderByDescending(e => open.Count(j => j.CompanyId == e.Id)).ThenBy(e => e.Name).ThenBy(e => e.Id)
            .Select(e => e.Id).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new PagedResult<CompanySummary>(await SummariesAsync(ids, ct), total);
    }

    // In the order of the ids. The name and logo are those of the newest open listing, else the profile name.
    private async Task<IReadOnlyList<CompanySummary>> SummariesAsync(IReadOnlyList<int> ids, CancellationToken ct)
    {
        var names = await db.Employers.AsNoTracking().Where(e => ids.Contains(e.Id)).Select(e => new { e.Id, e.Name }).ToListAsync(ct);
        var jobs = await OpenJobs().Where(j => j.CompanyId != null && ids.Contains(j.CompanyId.Value))
            .OrderByDescending(j => j.CreatedAt).ThenByDescending(j => j.Id)
            .Select(j => new { CompanyId = j.CompanyId!.Value, j.Company, j.Logo, j.Location }).ToListAsync(ct);
        var byCompany = jobs.ToLookup(j => j.CompanyId);
        return ids.Select(id =>
        {
            var own = byCompany[id].ToList();
            var name = own.FirstOrDefault()?.Company ?? names.FirstOrDefault(n => n.Id == id)?.Name ?? "";
            return new CompanySummary(id, name, own.FirstOrDefault(j => j.Logo != null)?.Logo, own.Count, own.Select(j => j.Location).Distinct().ToList());
        }).ToList();
    }

    public async Task<CompanyProfile?> FindAsync(int id, CancellationToken ct)
    {
        var approved = db.Jobs.AsNoTracking().Where(j => j.CompanyId == id && j.DeletedAt == null && (j.Status == JobStatus.Active || j.Status == JobStatus.Closed));
        var employer = await PublicEmployers().Where(e => e.Id == id)
            .Select(e => new { e.Name, e.Industry, e.Website, e.CompanySize, e.Address, e.Description }).FirstOrDefaultAsync(ct);
        var latest = await approved.OrderByDescending(j => j.CreatedAt).Select(j => new { j.Company, j.Logo }).FirstOrDefaultAsync(ct);
        if (employer is null || latest is null) return null;

        var open = await OpenJobs().CountAsync(j => j.CompanyId == id, ct);
        return new CompanyProfile(id, latest.Company, latest.Logo, employer.Industry, employer.Website, employer.CompanySize, employer.Address, employer.Description, open);
    }

    public Task<PagedResult<Job>> ListOpenJobsAsync(int companyId, int page, int pageSize, CancellationToken ct) =>
        PageAsync(OpenJobs().Where(j => j.CompanyId == companyId && PublicEmployers().Any(e => e.Id == companyId)), page, pageSize, ct);

    public Task<PagedResult<Job>> ListFollowedJobsAsync(int userId, int page, int pageSize, CancellationToken ct) =>
        PageAsync(OpenJobs().Where(j => db.CompanyFollows.Any(f => f.UserId == userId && f.EmployerId == j.CompanyId) && PublicEmployers().Any(e => e.Id == j.CompanyId)), page, pageSize, ct);

    private static async Task<PagedResult<Job>> PageAsync(IQueryable<JobEntity> jobs, int page, int pageSize, CancellationToken ct)
    {
        var total = await jobs.CountAsync(ct);
        var items = await jobs.OrderByDescending(j => j.CreatedAt).ThenByDescending(j => j.Id)
            .Skip((page - 1) * pageSize).Take(pageSize).Select(EfJobRepository.ToDomain).ToListAsync(ct);
        return new PagedResult<Job>(items, total);
    }

    public async Task<IReadOnlyList<CompanySummary>> ListFollowedAsync(int userId, CancellationToken ct)
    {
        var ids = await db.CompanyFollows.AsNoTracking().Where(f => f.UserId == userId && PublicEmployers().Any(e => e.Id == f.EmployerId))
            .OrderByDescending(f => f.CreatedAt).Select(f => f.EmployerId).Take(CompanyService.MaxFollowed).ToListAsync(ct);
        return await SummariesAsync(ids, ct);
    }

    public async Task<FollowOutcome> FollowAsync(int userId, int companyId, int limit, CancellationToken ct)
    {
        if (await FindAsync(companyId, ct) is null) return FollowOutcome.NotFound;
        if (await db.CompanyFollows.AnyAsync(f => f.UserId == userId && f.EmployerId == companyId, ct)) return FollowOutcome.Done;
        if (await db.CompanyFollows.CountAsync(f => f.UserId == userId, ct) >= limit) return FollowOutcome.LimitReached;

        db.CompanyFollows.Add(new CompanyFollowEntity { UserId = userId, EmployerId = companyId, CreatedAt = clock.GetUtcNow().UtcDateTime });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // a second tap at the same moment: the row is there, which is what was asked for
            db.ChangeTracker.Clear();
            if (!await db.CompanyFollows.AnyAsync(f => f.UserId == userId && f.EmployerId == companyId, ct)) throw;
        }

        return FollowOutcome.Done;
    }

    public Task UnfollowAsync(int userId, int companyId, CancellationToken ct) =>
        db.CompanyFollows.Where(f => f.UserId == userId && f.EmployerId == companyId).ExecuteDeleteAsync(ct);
}
