using JobHot.Application.Alerts;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfSavedSearchRepository(JobHotDbContext db) : ISavedSearchRepository
{
    public async Task<IReadOnlyList<SavedSearch>> ListAsync(int userId, CancellationToken ct) =>
        await db.SavedSearches.AsNoTracking()
            .Where(s => s.UserId == userId)
            .OrderByDescending(s => s.Id)
            .Select(s => new SavedSearch(s.Id, s.UserId, s.Label, s.Query, s.Alerts))
            .ToListAsync(ct);

    public async Task<SavedSearch> AddAsync(int userId, string label, string query, CancellationToken ct)
    {
        var entity = new SavedSearchEntity { UserId = userId, Label = label, Query = query };
        db.SavedSearches.Add(entity);
        try
        {
            await db.SaveChangesAsync(ct);
            return new SavedSearch(entity.Id, userId, label, query, false);
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            // A concurrent request saved the same query first: return that row.
            db.Entry(entity).State = EntityState.Detached;
            return await db.SavedSearches.AsNoTracking()
                .Where(s => s.UserId == userId && s.Query == query)
                .Select(s => new SavedSearch(s.Id, s.UserId, s.Label, s.Query, s.Alerts))
                .FirstAsync(ct);
        }
    }

    public Task SetAlertsAsync(int id, bool on, CancellationToken ct) =>
        db.SavedSearches.Where(s => s.Id == id).ExecuteUpdateAsync(set => set.SetProperty(s => s.Alerts, on), ct);

    public Task DeleteAsync(int userId, int id, CancellationToken ct) =>
        db.SavedSearches.Where(s => s.Id == id && s.UserId == userId).ExecuteDeleteAsync(ct);

    public async Task<IReadOnlyList<AlertSubscription>> ListAlertingAsync(CancellationToken ct) =>
        await (from s in db.SavedSearches.AsNoTracking()
               join u in db.Users on s.UserId equals u.Id
               where s.Alerts && u.Status == UserStatus.Active && u.Role == UserRole.User
               select new { s, u })
            .Select(x => new AlertSubscription(new SavedSearch(x.s.Id, x.s.UserId, x.s.Label, x.s.Query, x.s.Alerts), x.u.Email, x.u.FullName))
            .ToListAsync(ct);

    public async Task<IReadOnlyList<int>> CoveredJobIdsAsync(int searchId, CancellationToken ct) =>
        await db.SavedSearchJobs.AsNoTracking().Where(x => x.SearchId == searchId).Select(x => x.JobId).ToListAsync(ct);

    public async Task CoverAsync(int searchId, IReadOnlyList<int> jobIds, CancellationToken ct)
    {
        var known = (await CoveredJobIdsAsync(searchId, ct)).ToHashSet();
        db.SavedSearchJobs.AddRange(jobIds.Where(id => !known.Contains(id)).Distinct().Select(id => new SavedSearchJobEntity { SearchId = searchId, JobId = id }));
        await db.SaveChangesAsync(ct);
    }
}
