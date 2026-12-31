using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfSavedJobRepository(JobHotDbContext db) : ISavedJobRepository
{
    public Task<bool> IsSavedAsync(int userId, int jobId, CancellationToken ct) =>
        db.SavedJobs.AnyAsync(s => s.UserId == userId && s.JobId == jobId, ct);

    public async Task SaveAsync(int userId, int jobId, CancellationToken ct)
    {
        if (await IsSavedAsync(userId, jobId, ct)) return;

        db.SavedJobs.Add(new SavedJobEntity { UserId = userId, JobId = jobId });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            // A concurrent request saved it first: the goal state ("saved") is reached, so this is still success.
        }
    }

    public Task RemoveAsync(int userId, int jobId, CancellationToken ct) =>
        db.SavedJobs.Where(s => s.UserId == userId && s.JobId == jobId).ExecuteDeleteAsync(ct);

    public async Task<IReadOnlyList<SavedJob>> ListAsync(int userId, CancellationToken ct) =>
        await db.SavedJobs.AsNoTracking()
            .Where(s => s.UserId == userId && s.Job.DeletedAt == null)
            .OrderByDescending(s => s.SavedAt).ThenBy(s => s.Id)
            .Select(s => new SavedJob(s.JobId, s.SavedAt, s.Job.Title, s.Job.Company, s.Job.Location, s.Job.Salary, s.Job.WorkType, s.Job.Level, s.Job.Logo, s.Job.Deadline))
            .ToListAsync(ct);

    public async Task<PagedResult<SavedJob>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct, int? listId = null)
    {
        var rows = db.SavedJobs.AsNoTracking().Where(s => s.UserId == userId && s.Job.DeletedAt == null);
        if (listId == 0) rows = rows.Where(s => s.ListId == null);
        else if (listId != null) rows = rows.Where(s => s.ListId == listId);
        var total = await rows.CountAsync(ct);
        var items = await rows
            .OrderByDescending(s => s.SavedAt).ThenBy(s => s.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(s => new SavedJob(s.JobId, s.SavedAt, s.Job.Title, s.Job.Company, s.Job.Location, s.Job.Salary, s.Job.WorkType, s.Job.Level, s.Job.Logo, s.Job.Deadline, s.ListId))
            .ToListAsync(ct);

        return new PagedResult<SavedJob>(items, total);
    }
}
