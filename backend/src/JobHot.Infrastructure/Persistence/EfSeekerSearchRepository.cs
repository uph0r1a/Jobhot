using JobHot.Application.Seekers;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfSeekerSearchRepository(JobHotDbContext db) : ISeekerSearchRepository
{
    public Task<bool> IsOpenAsync(int userId, CancellationToken ct) => db.SeekersOpen.AnyAsync(o => o.UserId == userId, ct);

    public async Task SetOpenAsync(int userId, bool open, DateTime now, CancellationToken ct)
    {
        if (!open) await db.SeekersOpen.Where(o => o.UserId == userId).ExecuteDeleteAsync(ct);
        else if (!await IsOpenAsync(userId, ct))
        {
            db.SeekersOpen.Add(new SeekerOpenEntity { UserId = userId, OpenedAt = now });
            await db.SaveChangesAsync(ct);
        }
    }

    public async Task<IReadOnlyList<OpenSeeker>> SearchAsync(SeekerFilter filter, int take, CancellationToken ct)
    {
        var found = from o in db.SeekersOpen.AsNoTracking()
                    join u in db.Users on o.UserId equals u.Id
                    where u.DeletedAt == null && u.Status == UserStatus.Active && u.Role == UserRole.User
                    select new { o.OpenedAt, User = u };
        if (!string.IsNullOrWhiteSpace(filter.Query))
        {
            var words = EfHelpers.ContainsPattern(filter.Query);
            found = found.Where(x => EF.Functions.Like(EF.Functions.Collate(x.User.Position!, EfHelpers.SearchCollation), words, EfHelpers.LikeEscapeCharacter) || EF.Functions.Like(EF.Functions.Collate(x.User.Skills!, EfHelpers.SearchCollation), words, EfHelpers.LikeEscapeCharacter));
        }

        if (!string.IsNullOrWhiteSpace(filter.Industry)) found = found.Where(x => x.User.Industry == filter.Industry);
        if (!string.IsNullOrWhiteSpace(filter.Experience)) found = found.Where(x => x.User.Experience == filter.Experience);
        if (!string.IsNullOrWhiteSpace(filter.Location))
        {
            var place = EfHelpers.ContainsPattern(filter.Location);
            found = found.Where(x => EF.Functions.Like(EF.Functions.Collate(x.User.Address!, EfHelpers.SearchCollation), place, EfHelpers.LikeEscapeCharacter));
        }

        return await found.OrderByDescending(x => x.OpenedAt).Take(take)
            .Select(x => new OpenSeeker(x.User.Id, x.User.FullName, x.User.Position, x.User.Experience, x.User.Industry, x.User.Address, x.User.Skills))
            .ToListAsync(ct);
    }

    public Task<ContactingEmployer?> FindEmployerAsync(int userId, CancellationToken ct) => db.Employers.AsNoTracking()
        .Where(e => e.UserId == userId && e.User.DeletedAt == null)
        .Select(e => new ContactingEmployer(e.Name ?? e.User.FullName, e.User.Email, e.VerifiedAt != null))
        .SingleOrDefaultAsync(ct);

    public Task<string?> FindOpenEmailAsync(int seekerId, CancellationToken ct) => db.Users.AsNoTracking()
        .Where(u => u.Id == seekerId && u.DeletedAt == null && u.Status == UserStatus.Active && db.SeekersOpen.Any(o => o.UserId == u.Id))
        .Select(u => (string?)u.Email)
        .SingleOrDefaultAsync(ct);

    public async Task<bool> TryRecordContactAsync(int employerId, int seekerId, DateTime since, DateTime now, CancellationToken ct)
    {
        var mine = db.SeekerContacts.Where(c => c.EmployerId == employerId && c.SeekerId == seekerId);
        if (await mine.Where(c => c.SentAt < since).ExecuteUpdateAsync(set => set.SetProperty(c => c.SentAt, now), ct) > 0) return true;
        if (await mine.AnyAsync(ct)) return false;
        db.SeekerContacts.Add(new SeekerContactEntity { EmployerId = employerId, SeekerId = seekerId, SentAt = now });
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException)
        {
            return false;
        }
    }
}
