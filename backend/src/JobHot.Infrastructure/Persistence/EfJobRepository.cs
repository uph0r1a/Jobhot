using System.Linq.Expressions;
using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfJobRepository(JobHotDbContext db, TimeProvider clock) : IJobRepository
{
    // A deadline is open through the end of that day in Vietnam (API-03, BUG-18); see JobCalendar.
    private DateOnly Today() => JobCalendar.Today(clock);

    // One projection, reused by every query: only the columns the domain record needs are selected (no entity loading).
    internal static readonly Expression<Func<JobEntity, Job>> ToDomain = j => new Job(
        j.Id, j.Employer == null ? (int?)null : j.Employer.UserId, j.CategoryId, j.Title, j.Company, j.Logo, j.Location, j.WorkType, j.Level, j.Salary,
        j.Description, j.Requirements, j.Benefits, j.Responsibilities, j.Quantity, j.Gender, j.Experience,
        j.CompanyWebsite, j.CompanySize, j.CompanyField, j.CompanyAddress, j.CompanyDescription,
        j.Applicants, j.Deadline, j.Status, j.CreatedAt,
        j.Category == null ? null : j.Category.Name,
        j.Category == null ? null : j.Category.Icon,
        j.SalaryMin, j.SalaryMax, j.SalaryCurrency, j.SalaryNegotiable, j.WorkMode,
        // The copied name must still be the verified one, so an old posting never borrows the badge of a later rename.
        j.Employer != null && j.Employer.VerifiedAt != null && j.Employer.Name == j.Company) { RequiresCv = j.RequiresCv };

    // NEW-108: the list rows leave the long text columns in the database. The same record, so every mapper still works.
    internal static readonly Expression<Func<JobEntity, Job>> ToListRow = j => new Job(
        j.Id, j.Employer == null ? (int?)null : j.Employer.UserId, j.CategoryId, j.Title, j.Company, j.Logo, j.Location, j.WorkType, j.Level, j.Salary,
        null, null, null, null, j.Quantity, j.Gender, j.Experience,
        null, null, null, null, null,
        j.Applicants, j.Deadline, j.Status, j.CreatedAt,
        j.Category == null ? null : j.Category.Name,
        j.Category == null ? null : j.Category.Icon,
        j.SalaryMin, j.SalaryMax, j.SalaryCurrency, j.SalaryNegotiable, j.WorkMode,
        j.Employer != null && j.Employer.VerifiedAt != null && j.Employer.Name == j.Company) { RequiresCv = j.RequiresCv };

    public async Task<PagedResult<Job>> SearchActiveAsync(JobSearchCriteria criteria, CancellationToken ct)
    {
        var today = Today();
        var query = db.Jobs.AsNoTracking().Where(j => j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today));

        if (criteria.Keyword is { } keyword)
        {
            var pattern = EfHelpers.ContainsPattern(keyword);
            query = query.Where(j => EF.Functions.Like(EF.Functions.Collate(j.Title, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter) || EF.Functions.Like(EF.Functions.Collate(j.Company, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter));
        }

        if (criteria.WorkType is { } workType) query = query.Where(j => j.WorkType == workType);
        if (criteria.Level is { } level) query = query.Where(j => j.Level == level);

        if (criteria.Location is { } location)
        {
            var pattern = EfHelpers.ContainsPattern(location);
            query = query.Where(j => EF.Functions.Like(EF.Functions.Collate(j.Location, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter));
        }

        // BUG-13: a number is a category_id, which survives a rename; a name still works for old links.
        if (criteria.Category is { } category)
            query = int.TryParse(category, out var categoryId) ? query.Where(j => j.CategoryId == categoryId) : query.Where(j => j.Category != null && j.Category.Name == category);

        // `Id` as the tie-break keeps the order deterministic for jobs posted in the same second. Both keys run the same way, so
        // `idx_jobs_public_list` (status, deleted_at, created_at, id) serves the order without a sort (NEW-108).
        var ordered = query.OrderByDescending(j => j.CreatedAt).ThenByDescending(j => j.Id);

        if (criteria.Page is null)
        {
            var all = await ordered.Select(ToDomain).ToListAsync(ct);
            return new PagedResult<Job>(all, all.Count);
        }

        var total = await query.CountAsync(ct);
        if (criteria.After is { } after)
        {
            // Rows without a creation time sort last, so they follow every dated row.
            var rest = after.CreatedAt is { } at
                ? ordered.Where(j => j.CreatedAt < at || (j.CreatedAt == at && j.Id < after.Id) || j.CreatedAt == null)
                : ordered.Where(j => j.CreatedAt == null && j.Id < after.Id);
            var next = await rest.OrderByDescending(j => j.CreatedAt).ThenByDescending(j => j.Id).Take(criteria.PageSize).Select(ToListRow).ToListAsync(ct);
            return new PagedResult<Job>(next, total);
        }

        if (criteria.Offset >= total) return new PagedResult<Job>([], total);
        var items = await ordered.Skip((int)criteria.Offset).Take(criteria.PageSize).Select(ToListRow).ToListAsync(ct);
        return new PagedResult<Job>(items, total);
    }

    public Task<Job?> FindActiveAsync(int id, CancellationToken ct) =>
        db.Jobs.AsNoTracking().Where(j => j.Id == id && j.Status == JobStatus.Active && j.DeletedAt == null).Select(ToDomain).FirstOrDefaultAsync(ct);

    public Task<Job?> FindForSeoAsync(int id, CancellationToken ct) =>
        db.Jobs.AsNoTracking().Where(j => j.Id == id && j.DeletedAt == null).Select(ToDomain).FirstOrDefaultAsync(ct);

    public async Task<IReadOnlyList<SitemapJob>> ListSitemapJobsAsync(int limit, CancellationToken ct)
    {
        var today = Today();
        return await db.Jobs.AsNoTracking()
            .Where(j => j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today))
            .OrderByDescending(j => j.CreatedAt).ThenByDescending(j => j.Id)
            .Take(limit)
            .Select(j => new SitemapJob(j.Id, j.Title, j.CreatedAt))
            .ToListAsync(ct);
    }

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
        // Jobs and companies count the same open postings (NEW-114c); candidates are all seekers. Soft-deleted rows are left out.
        var today = Today();
        var open = db.Jobs.Where(j => j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today));
        var jobs = await open.CountAsync(ct);
        var companies = await open.Select(j => j.Company).Distinct().CountAsync(ct);
        var candidates = await db.Users.CountAsync(u => u.Role == UserRole.User && u.DeletedAt == null, ct);
        return new SiteStats(jobs, companies, candidates);
    }
}
