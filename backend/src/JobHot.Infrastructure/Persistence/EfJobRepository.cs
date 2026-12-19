using System.Linq.Expressions;
using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfJobRepository(JobHotDbContext db, TimeProvider clock) : IJobRepository
{
    // Vietnam has no daylight saving, so a fixed UTC+7 offset gives "today" there; a deadline is open through the end of that day (API-03, BUG-18).
    private DateOnly Today() => DateOnly.FromDateTime((clock.GetUtcNow() + TimeSpan.FromHours(7)).DateTime);

    // One projection, reused by every query: only the columns the domain record needs are selected (no entity loading).
    internal static readonly Expression<Func<JobEntity, Job>> ToDomain = j => new Job(
        j.Id, j.Employer == null ? (int?)null : j.Employer.UserId, j.CategoryId, j.Title, j.Company, j.Logo, j.Location, j.WorkType, j.Level, j.Salary,
        j.Description, j.Requirements, j.Benefits, j.Responsibilities, j.Quantity, j.Gender, j.Experience,
        j.CompanyWebsite, j.CompanySize, j.CompanyField, j.CompanyAddress, j.CompanyDescription,
        j.Applicants, j.Deadline, j.Status, j.CreatedAt,
        j.Category == null ? null : j.Category.Name,
        j.Category == null ? null : j.Category.Icon,
        j.SalaryMin, j.SalaryMax, j.SalaryCurrency, j.SalaryNegotiable);

    public async Task<PagedResult<Job>> SearchActiveAsync(JobSearchCriteria criteria, CancellationToken ct)
    {
        var today = Today();
        var query = db.Jobs.AsNoTracking().Where(j => j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today));

        if (criteria.Keyword is { } keyword)
        {
            var pattern = EfHelpers.ContainsPattern(keyword);
            query = query.Where(j => EF.Functions.Like(j.Title, pattern, EfHelpers.LikeEscapeCharacter) || EF.Functions.Like(j.Company, pattern, EfHelpers.LikeEscapeCharacter));
        }

        if (criteria.WorkType is { } workType) query = query.Where(j => j.WorkType == workType);
        if (criteria.Level is { } level) query = query.Where(j => j.Level == level);

        if (criteria.Location is { } location)
        {
            var pattern = EfHelpers.ContainsPattern(location);
            query = query.Where(j => EF.Functions.Like(j.Location, pattern, EfHelpers.LikeEscapeCharacter));
        }

        if (criteria.Category is { } category) query = query.Where(j => j.Category != null && j.Category.Name == category);

        // `Id` as the tie-break keeps the order deterministic (and equal to PHP's table order) for jobs posted in the same second.
        var ordered = query.OrderByDescending(j => j.CreatedAt).ThenBy(j => j.Id);

        if (criteria.Page is null)
        {
            var all = await ordered.Select(ToDomain).ToListAsync(ct);
            return new PagedResult<Job>(all, all.Count);
        }

        var total = await query.CountAsync(ct);
        if (criteria.Offset >= total) return new PagedResult<Job>([], total);
        var items = await ordered.Skip((int)criteria.Offset).Take(criteria.PageSize).Select(ToDomain).ToListAsync(ct);
        return new PagedResult<Job>(items, total);
    }

    public Task<Job?> FindActiveAsync(int id, CancellationToken ct) =>
        db.Jobs.AsNoTracking().Where(j => j.Id == id && j.Status == JobStatus.Active && j.DeletedAt == null).Select(ToDomain).FirstOrDefaultAsync(ct);

    public Task<bool> ExistsActiveAsync(int id, CancellationToken ct)
    {
        // "Active" here means open for applications: not closed, not deleted and not past its deadline (BUG-18).
        var today = Today();
        return db.Jobs.AnyAsync(j => j.Id == id && j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today), ct);
    }

    public async Task<IReadOnlyList<RelatedJob>> GetRelatedAsync(Job job, CancellationToken ct)
    {
        var jobId = job.Id;
        var location = job.Location;
        var today = Today();
        var query = db.Jobs.AsNoTracking().Where(j => j.Id != jobId && j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today));

        // SQL `category_id = NULL` is never true, so a job without a category only matches on location (same as PHP).
        query = job.CategoryId is { } categoryId
            ? query.Where(j => j.CategoryId == categoryId || j.Location == location)
            : query.Where(j => j.Location == location);

        return await query
            .OrderByDescending(j => j.CreatedAt).ThenBy(j => j.Id)
            .Take(3)
            .Select(j => new RelatedJob(j.Id, j.Title, j.Company, j.Salary, j.Location))
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<Job>> ListRecommendedAsync(int userId, string? industry, int limit, CancellationToken ct)
    {
        var today = Today();
        var open = db.Jobs.AsNoTracking()
            .Where(j => j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today) && !db.Applications.Any(a => a.UserId == userId && a.JobId == j.Id));

        var picked = new List<Job>();
        if (!string.IsNullOrWhiteSpace(industry))
        {
            picked = await open
                .Where(j => j.Category != null && j.Category.Name == industry)
                .OrderByDescending(j => j.CreatedAt).ThenBy(j => j.Id)
                .Take(limit)
                .Select(ToDomain)
                .ToListAsync(ct);
        }

        if (picked.Count < limit)
        {
            var taken = picked.Select(j => j.Id).ToList();
            var rest = await open
                .Where(j => !taken.Contains(j.Id))
                .OrderByDescending(j => j.CreatedAt).ThenBy(j => j.Id)
                .Take(limit - picked.Count)
                .Select(ToDomain)
                .ToListAsync(ct);
            picked.AddRange(rest);
        }

        return picked;
    }

    public async Task<SiteStats> GetStatsAsync(CancellationToken ct)
    {
        // Same definitions as the PHP endpoint (active jobs, distinct companies over all jobs, all seekers), minus soft-deleted rows.
        var today = Today();
        var jobs = await db.Jobs.CountAsync(j => j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today), ct);
        var companies = await db.Jobs.Where(j => j.DeletedAt == null).Select(j => j.Company).Distinct().CountAsync(ct);
        var candidates = await db.Users.CountAsync(u => u.Role == UserRole.User && u.DeletedAt == null, ct);
        return new SiteStats(jobs, companies, candidates);
    }
}
