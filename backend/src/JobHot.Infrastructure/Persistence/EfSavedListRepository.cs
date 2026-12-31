using JobHot.Application.Seeker;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfSavedListRepository(JobHotDbContext db) : ISavedListRepository
{
    public async Task<SavedLists> ListAsync(int userId, CancellationToken ct)
    {
        var lists = await db.SavedJobLists.AsNoTracking().Where(l => l.UserId == userId).OrderBy(l => l.Id)
            .Select(l => new SavedList(l.Id, l.Name, db.SavedJobs.Count(s => s.UserId == userId && s.ListId == l.Id && s.Job.DeletedAt == null)))
            .ToListAsync(ct);
        var unsorted = await db.SavedJobs.CountAsync(s => s.UserId == userId && s.ListId == null && s.Job.DeletedAt == null, ct);
        return new SavedLists(lists, unsorted);
    }

    public async Task<int?> CreateAsync(int userId, string name, CancellationToken ct)
    {
        var entity = new SavedJobListEntity { UserId = userId, Name = name };
        db.SavedJobLists.Add(entity);
        try
        {
            await db.SaveChangesAsync(ct);
            return entity.Id;
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            db.Entry(entity).State = EntityState.Detached;
            return null;
        }
    }

    public async Task<bool> RenameAsync(int userId, int listId, string name, CancellationToken ct)
    {
        try
        {
            return await db.SavedJobLists.Where(l => l.Id == listId && l.UserId == userId)
                .ExecuteUpdateAsync(update => update.SetProperty(l => l.Name, name), ct) == 1;
        }
        catch (MySqlConnector.MySqlException exception) when (exception.ErrorCode == MySqlConnector.MySqlErrorCode.DuplicateKeyEntry)
        {
            return false;
        }
    }

    public async Task<bool> DeleteAsync(int userId, int listId, CancellationToken ct) =>
        await db.SavedJobLists.Where(l => l.Id == listId && l.UserId == userId).ExecuteDeleteAsync(ct) == 1;

    public async Task<bool> AssignAsync(int userId, int jobId, int? listId, CancellationToken ct)
    {
        if (listId != null && !await db.SavedJobLists.AnyAsync(l => l.Id == listId && l.UserId == userId, ct)) return false;

        var bookmark = db.SavedJobs.Where(s => s.UserId == userId && s.JobId == jobId);
        if (!await bookmark.AnyAsync(ct)) return false;
        await bookmark.ExecuteUpdateAsync(update => update.SetProperty(s => s.ListId, listId), ct);
        return true;
    }
}
