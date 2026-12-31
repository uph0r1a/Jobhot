using System.Text;
using JobHot.Application.Admin;
using JobHot.Application.Auth;
using JobHot.Application.Maintenance;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfTwoFactorRepository(JobHotDbContext db) : ITwoFactorRepository
{
    public Task<TwoFactorRow?> FindAsync(int userId, CancellationToken ct) =>
        db.Totp.AsNoTracking().Where(t => t.UserId == userId).Select(t => new TwoFactorRow(t.Secret, t.EnabledAt != null, t.LockedUntil)).FirstOrDefaultAsync(ct);

    public async Task SavePendingAsync(int userId, string secret, DateTime now, CancellationToken ct)
    {
        await db.Totp.Where(t => t.UserId == userId && t.EnabledAt == null).ExecuteDeleteAsync(ct);
        db.Totp.Add(new UserTotpEntity { UserId = userId, Secret = secret, CreatedAt = now });
        await db.SaveChangesAsync(ct);
    }

    public async Task EnableAsync(int userId, long usedStep, IReadOnlyList<string> recoveryHashes, DateTime now, CancellationToken ct)
    {
        await db.RecoveryCodes.Where(c => c.UserId == userId).ExecuteDeleteAsync(ct);
        db.RecoveryCodes.AddRange(recoveryHashes.Select(hash => new RecoveryCodeEntity { UserId = userId, CodeHash = hash }));
        await db.SaveChangesAsync(ct);
        // Last, so a failure above leaves two-step sign-in off rather than on without recovery codes.
        await db.Totp.Where(t => t.UserId == userId)
            .ExecuteUpdateAsync(set => set.SetProperty(t => t.EnabledAt, (DateTime?)now).SetProperty(t => t.LastStep, usedStep), ct);
    }

    public async Task RemoveAsync(int userId, CancellationToken ct)
    {
        await db.Totp.Where(t => t.UserId == userId).ExecuteDeleteAsync(ct);
        await db.RecoveryCodes.Where(c => c.UserId == userId).ExecuteDeleteAsync(ct);
    }

    public async Task<bool> TryUseStepAsync(int userId, long step, CancellationToken ct) =>
        await db.Totp.Where(t => t.UserId == userId && t.LastStep < step).ExecuteUpdateAsync(set => set.SetProperty(t => t.LastStep, step), ct) > 0;

    public async Task<bool> TryUseRecoveryCodeAsync(int userId, string codeHash, DateTime now, CancellationToken ct) =>
        await db.RecoveryCodes.Where(c => c.UserId == userId && c.CodeHash == codeHash && c.UsedAt == null)
            .ExecuteUpdateAsync(set => set.SetProperty(c => c.UsedAt, (DateTime?)now), ct) > 0;

    public async Task RecordFailureAsync(int userId, int limit, DateTime until, CancellationToken ct)
    {
        await db.Totp.Where(t => t.UserId == userId).ExecuteUpdateAsync(set => set.SetProperty(t => t.FailedAttempts, t => t.FailedAttempts + 1), ct);
        await db.Totp.Where(t => t.UserId == userId && t.FailedAttempts >= limit)
            .ExecuteUpdateAsync(set => set.SetProperty(t => t.FailedAttempts, 0).SetProperty(t => t.LockedUntil, (DateTime?)until), ct);
    }

    public Task ClearFailuresAsync(int userId, CancellationToken ct) =>
        db.Totp.Where(t => t.UserId == userId).ExecuteUpdateAsync(set => set.SetProperty(t => t.FailedAttempts, 0).SetProperty(t => t.LockedUntil, (DateTime?)null), ct);

    public Task<int> CountRecoveryCodesAsync(int userId, CancellationToken ct) => db.RecoveryCodes.CountAsync(c => c.UserId == userId && c.UsedAt == null, ct);
}

internal sealed class EfExternalLoginRepository(JobHotDbContext db) : IExternalLoginRepository
{
    public Task<int?> FindUserIdAsync(string provider, string subject, CancellationToken ct)
    {
        var id = Encoding.UTF8.GetBytes(subject);
        return db.ExternalLogins.AsNoTracking().Where(l => l.Provider == provider && l.Subject == id).Select(l => (int?)l.UserId).FirstOrDefaultAsync(ct);
    }

    public async Task LinkAsync(int userId, string provider, string subject, DateTime now, CancellationToken ct)
    {
        var id = Encoding.UTF8.GetBytes(subject);
        // A link to an account that no longer exists for sign-in is replaced.
        await db.ExternalLogins.Where(l => l.Provider == provider && l.Subject == id).ExecuteDeleteAsync(ct);
        db.ExternalLogins.Add(new ExternalLoginEntity { UserId = userId, Provider = provider, Subject = id, CreatedAt = now });
        await db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<string>> ProvidersAsync(int userId, CancellationToken ct) =>
        await db.ExternalLogins.AsNoTracking().Where(l => l.UserId == userId).Select(l => l.Provider).Distinct().ToListAsync(ct);

    public Task UnlinkAsync(int userId, string provider, CancellationToken ct) =>
        db.ExternalLogins.Where(l => l.UserId == userId && l.Provider == provider).ExecuteDeleteAsync(ct);
}

internal sealed class EfMaintenanceRepository(JobHotDbContext db) : IMaintenanceRepository
{
    public async Task<IReadOnlyList<int>> CloseExpiredJobsAsync(DateOnly today, CancellationToken ct)
    {
        var due = db.Jobs.Where(j => j.DeletedAt == null && j.Status == JobStatus.Active && j.Deadline != null && j.Deadline < today);
        var ids = await due.Select(j => j.Id).ToListAsync(ct);
        if (ids.Count > 0)
            await due.Where(j => ids.Contains(j.Id)).ExecuteUpdateAsync(set => set.SetProperty(j => j.Status, JobStatus.Closed), ct);
        return ids;
    }

    public Task<int> DeleteDeadPasswordResetsAsync(DateTime createdBefore, DateTime now, CancellationToken ct) =>
        db.PasswordResets.Where(r => r.CreatedAt < createdBefore && (r.UsedAt != null || (r.OtpExpiresAt < now && (r.ResetExpiresAt == null || r.ResetExpiresAt < now))))
            .ExecuteDeleteAsync(ct);

    public Task<int> DeleteEndedSessionsAsync(DateTime now, CancellationToken ct) =>
        db.Sessions.Where(s => s.ExpiresAt < now || s.RevokedAt != null).ExecuteDeleteAsync(ct);

    public Task<int> DeleteExpiredEmailChangesAsync(DateTime now, CancellationToken ct) =>
        db.EmailChanges.Where(e => e.ExpiresAt < now).ExecuteDeleteAsync(ct);
}

internal sealed class EfAdminAccountRepository(JobHotDbContext db) : IAdminAccountRepository
{
    public Task ReactivateAsync(int userId, CancellationToken ct) =>
        db.Users.Where(u => u.Id == userId && u.Role == UserRole.Admin).ExecuteUpdateAsync(set => set.SetProperty(u => u.Status, UserStatus.Active), ct);
}
