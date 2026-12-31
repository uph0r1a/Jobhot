using JobHot.Application.Admin;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfModerationRepository(JobHotDbContext db) : IModerationRepository
{
    public async Task<bool> AddReportAsync(int userId, int jobId, string reason, DateTime now, CancellationToken ct)
    {
        if (!await db.Jobs.AnyAsync(j => j.Id == jobId && j.Status == JobStatus.Active && j.DeletedAt == null, ct)) return false;
        if (await db.JobReports.AnyAsync(r => r.JobId == jobId && r.UserId == userId, ct)) return true;

        var entity = new JobReportEntity { JobId = jobId, UserId = userId, Reason = reason, CreatedAt = now };
        db.JobReports.Add(entity);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            db.Entry(entity).State = EntityState.Detached;
        }
        return true;
    }

    public async Task<PagedResult<JobReport>> ListReportsAsync(int page, int pageSize, CancellationToken ct)
    {
        var total = await db.JobReports.CountAsync(r => r.ResolvedAt == null && db.Jobs.Any(j => j.Id == r.JobId && j.DeletedAt == null), ct);
        var items = await db.JobReports.AsNoTracking()
            .Join(db.Jobs, report => report.JobId, job => job.Id, (report, job) => new { report, job })
            .Join(db.Users, pair => pair.report.UserId, user => user.Id, (pair, user) => new { pair.report, pair.job, user })
            .Where(x => x.report.ResolvedAt == null && x.job.DeletedAt == null)
            .OrderBy(x => x.report.CreatedAt).ThenBy(x => x.report.Id)
            .Skip((int)Math.Min(int.MaxValue, (long)(page - 1) * pageSize)).Take(pageSize)
            .Select(x => new JobReport(x.report.Id, x.job.Id, x.job.Title, x.job.Company, x.user.Email, x.report.Reason, x.report.CreatedAt))
            .ToListAsync(ct);
        return new PagedResult<JobReport>(items, total);
    }

    public async Task<int?> ResolveAsync(int reportId, DateTime now, CancellationToken ct)
    {
        var open = db.JobReports.Where(r => r.Id == reportId && r.ResolvedAt == null);
        var jobId = await open.Select(r => (int?)r.JobId).FirstOrDefaultAsync(ct);
        if (jobId == null) return null;
        return await open.ExecuteUpdateAsync(update => update.SetProperty(r => r.ResolvedAt, now), ct) == 1 ? jobId : null;
    }

    public async Task<IReadOnlyList<DateTime>> ApplicationTimesSinceAsync(DateTime since, CancellationToken ct) =>
        await db.Applications.AsNoTracking().Where(a => a.AppliedAt != null && a.AppliedAt >= since).Select(a => a.AppliedAt!.Value).ToListAsync(ct);

    public async Task<IReadOnlyList<CategoryCount>> TopCategoriesAsync(int limit, CancellationToken ct)
    {
        var rows = await db.Jobs.AsNoTracking().Where(j => j.DeletedAt == null && j.Category != null)
            .GroupBy(j => j.Category!.Name)
            .Select(g => new { Name = g.Key, Jobs = g.Count() })
            .OrderByDescending(g => g.Jobs).ThenBy(g => g.Name)
            .Take(limit)
            .ToListAsync(ct);
        return rows.Select(row => new CategoryCount(row.Name, row.Jobs)).ToList();
    }
}
