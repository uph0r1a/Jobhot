using JobHot.Application.Auth;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfEmailVerificationRepository(JobHotDbContext db) : IEmailVerificationRepository
{
    public Task<VerificationAccount?> FindAsync(int userId, CancellationToken ct) =>
        db.Users.AsNoTracking().Where(u => u.Id == userId && u.DeletedAt == null)
            .Select(u => new VerificationAccount(u.Id, u.Email, u.EmailVerificationRequired)).FirstOrDefaultAsync(ct);

    public Task<VerificationAccount?> FindByEmailAsync(string email, CancellationToken ct) =>
        db.Users.AsNoTracking().Where(u => u.Email == email && u.DeletedAt == null)
            .Select(u => new VerificationAccount(u.Id, u.Email, u.EmailVerificationRequired)).FirstOrDefaultAsync(ct);

    public Task RequireAsync(int userId, CancellationToken ct) =>
        db.Users.Where(u => u.Id == userId).ExecuteUpdateAsync(update => update.SetProperty(u => u.EmailVerificationRequired, true), ct);

    public Task MarkVerifiedAsync(int userId, DateTime now, CancellationToken ct) =>
        db.Users.Where(u => u.Id == userId).ExecuteUpdateAsync(update => update
            .SetProperty(u => u.EmailVerificationRequired, false).SetProperty(u => u.EmailVerifiedAt, now), ct);
}
