using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfApplicationRepository(JobHotDbContext db) : IApplicationRepository
{
    public Task<bool> HasAppliedAsync(int userId, int jobId, CancellationToken ct) =>
        db.Applications.AnyAsync(a => a.UserId == userId && a.JobId == jobId, ct);

    public async Task<bool> TryCreateAsync(int userId, int jobId, CancellationToken ct)
    {
        if (await HasAppliedAsync(userId, jobId, ct)) return false;

        // The CV on file today is copied onto the application, so what the employer sees does not change when the candidate uploads another one (NEW-20).
        var cvFileId = await db.Users.Where(u => u.Id == userId).Select(u => u.CvFileId).FirstOrDefaultAsync(ct);

        db.Applications.Add(new ApplicationEntity { UserId = userId, JobId = jobId, Status = ApplicationStatus.New, CvFileId = cvFileId });
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            return false; // the unique (job, user) key caught a concurrent double submit
        }
    }

    public async Task<IReadOnlyList<AppliedJob>> ListForUserAsync(int userId, CancellationToken ct) =>
        await db.Applications.AsNoTracking()
            .Where(a => a.UserId == userId)
            .OrderByDescending(a => a.AppliedAt).ThenBy(a => a.Id)
            .Select(a => new AppliedJob(a.Id, a.JobId, a.Status, a.AppliedAt, a.Job.Title, a.Job.Company, a.Job.Location, a.Job.Salary, a.Job.Logo))
            .ToListAsync(ct);

    public async Task<PagedResult<AppliedJob>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct)
    {
        var rows = db.Applications.AsNoTracking().Where(a => a.UserId == userId);
        var total = await rows.CountAsync(ct);
        var items = await rows
            .OrderByDescending(a => a.AppliedAt).ThenBy(a => a.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(a => new AppliedJob(a.Id, a.JobId, a.Status, a.AppliedAt, a.Job.Title, a.Job.Company, a.Job.Location, a.Job.Salary, a.Job.Logo))
            .ToListAsync(ct);

        return new PagedResult<AppliedJob>(items, total);
    }
}
