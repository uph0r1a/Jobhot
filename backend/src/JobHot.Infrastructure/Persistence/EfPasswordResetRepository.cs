using System.Linq.Expressions;
using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfPasswordResetRepository(JobHotDbContext db) : IPasswordResetRepository
{
    // An expression, so EF selects exactly these columns (API-06) instead of materialising the entity.
    private static readonly Expression<Func<PasswordResetEntity, PasswordResetRecord>> ToRecord = e =>
        new PasswordResetRecord(e.Id, e.Email, e.OtpHash, e.OtpExpiresAt, e.Attempts, e.VerifiedAt, e.ResetTokenHash, e.ResetExpiresAt, e.UsedAt, e.CreatedAt);

    public Task<PasswordResetRecord?> FindLatestAsync(string email, CancellationToken ct) =>
        db.PasswordResets.AsNoTracking().Where(r => r.Email == email).OrderByDescending(r => r.Id).Select(ToRecord).FirstOrDefaultAsync(ct);

    public Task<int> CountSinceAsync(string email, DateTime sinceUtc, CancellationToken ct) =>
        db.PasswordResets.CountAsync(r => r.Email == email && r.CreatedAt >= sinceUtc, ct);

    public async Task CreateAsync(NewPasswordReset reset, CancellationToken ct)
    {
        // Only one request per account can be open at a time: the older ones are closed before the new one exists.
        await CloseAllAsync(reset.Email, reset.CreatedAt, ct);

        db.PasswordResets.Add(new PasswordResetEntity
        {
            Email = reset.Email,
            OtpHash = reset.OtpHash,
            OtpExpiresAt = reset.OtpExpiresAt,
            CreatedAt = reset.CreatedAt,
        });
        await db.SaveChangesAsync(ct);
    }

    public Task<PasswordResetRecord?> FindOpenOtpAsync(string email, DateTime nowUtc, CancellationToken ct) =>
        db.PasswordResets.AsNoTracking()
            .Where(r => r.Email == email && r.UsedAt == null && r.VerifiedAt == null && r.OtpExpiresAt > nowUtc)
            .OrderByDescending(r => r.Id)
            .Select(ToRecord)
            .FirstOrDefaultAsync(ct);

    public async Task<int> RecordFailedAttemptAsync(int id, CancellationToken ct)
    {
        await db.PasswordResets.Where(r => r.Id == id)
            .ExecuteUpdateAsync(setters => setters.SetProperty(r => r.Attempts, r => r.Attempts + 1), ct);

        return await db.PasswordResets.AsNoTracking().Where(r => r.Id == id).Select(r => r.Attempts).FirstOrDefaultAsync(ct);
    }

    public async Task CloseAsync(int id, DateTime nowUtc, CancellationToken ct) =>
        await db.PasswordResets.Where(r => r.Id == id && r.UsedAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(r => r.UsedAt, (DateTime?)nowUtc), ct);

    public async Task<bool> TryMarkVerifiedAsync(int id, string resetTokenHash, DateTime resetExpiresAt, DateTime nowUtc, CancellationToken ct) =>
        await db.PasswordResets.Where(r => r.Id == id && r.UsedAt == null && r.VerifiedAt == null && r.OtpExpiresAt > nowUtc)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(r => r.VerifiedAt, (DateTime?)nowUtc)
                .SetProperty(r => r.ResetTokenHash, (string?)resetTokenHash)
                .SetProperty(r => r.ResetExpiresAt, (DateTime?)resetExpiresAt), ct) > 0;

    public Task<PasswordResetRecord?> FindByResetTokenAsync(string resetTokenHash, CancellationToken ct) =>
        db.PasswordResets.AsNoTracking().Where(r => r.ResetTokenHash == resetTokenHash).Select(ToRecord).FirstOrDefaultAsync(ct);

    public async Task<bool> TryConsumeAsync(int id, DateTime nowUtc, CancellationToken ct) =>
        await db.PasswordResets.Where(r => r.Id == id && r.UsedAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(r => r.UsedAt, (DateTime?)nowUtc), ct) > 0;

    public async Task CloseAllAsync(string email, DateTime nowUtc, CancellationToken ct) =>
        await db.PasswordResets.Where(r => r.Email == email && r.UsedAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(r => r.UsedAt, (DateTime?)nowUtc), ct);
}
