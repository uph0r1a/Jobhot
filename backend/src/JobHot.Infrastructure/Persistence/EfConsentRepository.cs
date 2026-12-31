using JobHot.Application.Auth;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

public sealed class EfConsentRepository(JobHotDbContext db) : IConsentRepository
{
    public Task<string?> AcceptedVersionAsync(int userId, CancellationToken ct) =>
        db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.ConsentVersion).FirstOrDefaultAsync(ct);

    public Task AcceptAsync(int userId, string version, DateTime now, CancellationToken ct) =>
        db.Users.Where(u => u.Id == userId && u.DeletedAt == null)
            .ExecuteUpdateAsync(set => set.SetProperty(u => u.ConsentVersion, version).SetProperty(u => u.ConsentAt, (DateTime?)now), ct);
}
