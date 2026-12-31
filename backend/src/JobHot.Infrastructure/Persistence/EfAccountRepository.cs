using JobHot.Application.Account;
using JobHot.Application.Files;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;
using MySqlConnector;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfAccountRepository(JobHotDbContext db) : IAccountRepository
{
    public async Task AddSessionAsync(int userId, SessionRow session, string tokenHash, CancellationToken ct)
    {
        db.Sessions.Add(new SessionEntity { UserId = userId, FamilyId = session.Id, TokenHash = tokenHash, UserAgent = session.UserAgent, CreatedAt = session.CreatedAt, ExpiresAt = session.ExpiresAt });
        await db.SaveChangesAsync(ct);
    }

    public async Task<bool> ExtendSessionAsync(int userId, string tokenHash, DateTime now, DateTime expiresAt, DateTime createdAfter, CancellationToken ct) =>
        await db.Sessions.Where(s => s.TokenHash == tokenHash && s.UserId == userId && s.RevokedAt == null && s.ExpiresAt > now && s.CreatedAt > createdAfter)
            .ExecuteUpdateAsync(set => set.SetProperty(s => s.ExpiresAt, expiresAt), ct) > 0;

    public Task<bool> IsSessionLiveAsync(int userId, string tokenHash, DateTime now, CancellationToken ct) =>
        db.Sessions.AnyAsync(s => s.TokenHash == tokenHash && s.UserId == userId && s.RevokedAt == null && s.ExpiresAt > now, ct);

    public async Task<IReadOnlyList<SessionRow>> ListSessionsAsync(int userId, DateTime now, CancellationToken ct) =>
        await db.Sessions.AsNoTracking().Where(s => s.UserId == userId && s.RevokedAt == null && s.ExpiresAt > now).OrderByDescending(s => s.Id)
            .Select(s => new SessionRow(s.FamilyId, s.UserAgent, s.CreatedAt, s.ExpiresAt)).ToListAsync(ct);

    public Task RevokeSessionsAsync(int userId, string? onlyId, string? exceptId, DateTime now, CancellationToken ct)
    {
        var rows = db.Sessions.Where(s => s.UserId == userId && s.RevokedAt == null);
        if (onlyId is not null) rows = rows.Where(s => s.FamilyId == onlyId);
        if (exceptId is not null) rows = rows.Where(s => s.FamilyId != exceptId);
        return rows.ExecuteUpdateAsync(set => set.SetProperty(s => s.RevokedAt, (DateTime?)now), ct);
    }

    public async Task ReplaceEmailChangeAsync(int userId, string email, string codeHash, DateTime now, DateTime expires, CancellationToken ct)
    {
        await db.EmailChanges.Where(e => e.UserId == userId).ExecuteDeleteAsync(ct);
        db.EmailChanges.Add(new EmailChangeEntity { UserId = userId, Email = email, TokenHash = codeHash, CreatedAt = now, ExpiresAt = expires });
        await db.SaveChangesAsync(ct);
    }

    public Task<PendingEmail?> FindEmailChangeAsync(int userId, DateTime now, CancellationToken ct) =>
        db.EmailChanges.AsNoTracking().Where(e => e.UserId == userId && e.VerifiedAt == null && e.ExpiresAt > now)
            .Select(e => new PendingEmail(e.Email, e.TokenHash, e.Attempts)).FirstOrDefaultAsync(ct);

    public Task RecordEmailChangeFailureAsync(int userId, CancellationToken ct) =>
        db.EmailChanges.Where(e => e.UserId == userId).ExecuteUpdateAsync(set => set.SetProperty(e => e.Attempts, e => e.Attempts + 1), ct);

    public async Task<bool> ApplyEmailChangeAsync(int userId, string email, DateTime now, CancellationToken ct)
    {
        if (await db.Users.AnyAsync(u => u.Email == email && u.Id != userId, ct)) return false;
        try
        {
            await db.Users.Where(u => u.Id == userId && u.DeletedAt == null).ExecuteUpdateAsync(set => set.SetProperty(u => u.Email, email), ct);
        }
        catch (MySqlException exception) when (exception.ErrorCode == MySqlErrorCode.DuplicateKeyEntry)
        {
            return false;
        }

        await db.EmailChanges.Where(e => e.UserId == userId).ExecuteUpdateAsync(set => set.SetProperty(e => e.VerifiedAt, (DateTime?)now), ct);
        return true;
    }

    public async Task<IReadOnlyDictionary<string, object?>> ExportAsync(int userId, CancellationToken ct) => new Dictionary<string, object?>
    {
        ["account"] = await db.Users.AsNoTracking().Where(u => u.Id == userId)
            .Select(u => new { u.FullName, u.Email, u.Phone, u.Dob, u.Gender, u.Address, u.Position, u.Experience, u.Skills, u.Industry, u.Bio, u.Education, u.ConsentVersion, u.ConsentAt, u.CreatedAt })
            .FirstOrDefaultAsync(ct),
        ["company"] = await db.Employers.AsNoTracking().Where(e => e.UserId == userId)
            .Select(e => new { e.Name, e.Industry, e.Website, e.CompanySize, e.Address, e.Phone, e.Description }).FirstOrDefaultAsync(ct),
        ["applications"] = await db.Applications.AsNoTracking().Where(a => a.UserId == userId)
            .Select(a => new { a.JobId, a.Job.Title, a.Job.Company, a.Status, a.AppliedAt, a.CoverLetter }).ToListAsync(ct),
        ["savedJobs"] = await db.SavedJobs.AsNoTracking().Where(s => s.UserId == userId).Select(s => new { s.JobId, s.Job.Title, s.SavedAt }).ToListAsync(ct),
        ["savedSearches"] = await db.SavedSearches.AsNoTracking().Where(s => s.UserId == userId).Select(s => new { s.Label, s.Query, s.Alerts }).ToListAsync(ct),
        ["followedCompanies"] = await db.CompanyFollows.AsNoTracking().Where(f => f.UserId == userId)
            .Select(f => new { Name = db.Employers.Where(e => e.Id == f.EmployerId).Select(e => e.Name).FirstOrDefault(), f.CreatedAt }).ToListAsync(ct),
        ["messagesSent"] = await db.Messages.AsNoTracking().Where(m => m.SenderId == userId).Select(m => new { m.ApplicationId, m.Body, m.SentAt }).ToListAsync(ct),
        // What others wrote to this person, in the threads of their own applications or of their company's postings.
        ["messagesReceived"] = await db.Messages.AsNoTracking()
            .Where(m => m.SenderId != userId && (m.EmployerId == userId || db.Applications.Any(a => a.Id == m.ApplicationId && a.UserId == userId)))
            .Select(m => new { m.ApplicationId, m.Body, m.SentAt }).ToListAsync(ct),
        ["notificationDevices"] = await db.PushSubscriptions.AsNoTracking().Where(p => p.UserId == userId).Select(p => new { p.Endpoint, p.CreatedAt }).ToListAsync(ct),
        ["applicationHistory"] = await db.ApplicationEvents.AsNoTracking().Where(e => db.Applications.Any(a => a.Id == e.ApplicationId && a.UserId == userId)).Select(e => new { e.ApplicationId, e.Status, e.CreatedAt }).ToListAsync(ct),
        ["applicantNotes"] = await db.ApplicationNotes.AsNoTracking().Where(n => n.EmployerId == userId).Select(n => new { n.ApplicationId, n.Note, n.UpdatedAt }).ToListAsync(ct),
        ["openToWork"] = await db.SeekersOpen.AsNoTracking().Where(o => o.UserId == userId).Select(o => new { o.OpenedAt }).ToListAsync(ct),
        // Who wrote to whom is the other person's data too: only the times are given.
        ["recruiterContacts"] = await db.SeekerContacts.AsNoTracking().Where(c => c.SeekerId == userId || c.EmployerId == userId)
            .Select(c => new { Sent = c.EmployerId == userId, c.SentAt }).ToListAsync(ct),
        ["notifications"] = await db.Notifications.AsNoTracking().Where(n => n.UserId == userId).Select(n => new { n.Kind, n.Subject, n.Detail, n.CreatedAt, n.ReadAt }).ToListAsync(ct),
        ["savedJobLists"] = await db.SavedJobLists.AsNoTracking().Where(l => l.UserId == userId).Select(l => new { l.Name }).ToListAsync(ct),
        ["reminderSettings"] = await db.ReminderPreferences.AsNoTracking().Where(r => r.UserId == userId).Select(r => new { r.Deadlines, r.StaleApplications }).ToListAsync(ct),
        ["remindersSent"] = await db.RemindersSent.AsNoTracking().Where(r => r.UserId == userId).Select(r => new { r.Kind, r.SentAt }).ToListAsync(ct),
        ["interviews"] = await db.Interviews.AsNoTracking().Where(i => i.EmployerId == userId || db.Applications.Any(a => a.Id == i.ApplicationId && a.UserId == userId))
            .Select(i => new { i.ApplicationId, i.StartsAt, i.TimeZone, i.DurationMinutes, i.Details, i.Status }).ToListAsync(ct),
        ["jobReports"] = await db.JobReports.AsNoTracking().Where(r => r.UserId == userId).Select(r => new { r.JobId, r.Reason, r.CreatedAt }).ToListAsync(ct),
        ["linkedAccounts"] = await db.ExternalLogins.AsNoTracking().Where(l => l.UserId == userId).Select(l => new { l.Provider, l.CreatedAt }).ToListAsync(ct),
        ["twoStepSignIn"] = await db.Totp.AsNoTracking().AnyAsync(t => t.UserId == userId && t.EnabledAt != null, ct),
        ["sessions"] = await db.Sessions.AsNoTracking().Where(s => s.UserId == userId).Select(s => new { s.UserAgent, s.CreatedAt, s.ExpiresAt, s.RevokedAt }).ToListAsync(ct),
        ["files"] = await db.StoredFiles.AsNoTracking().Where(f => f.OwnerUserId == userId && f.DeletedAt == null).Select(f => new { f.OriginalName, f.ContentType, f.SizeBytes, f.CreatedAt }).ToListAsync(ct),
        ["orders"] = await db.BillingOrders.AsNoTracking().Where(o => o.UserId == userId).Select(o => new { o.Id, o.Plan, o.Months, o.Amount, o.PaidAt, o.ExpiresAt, o.CreatedAt }).ToListAsync(ct),
    };

    public async Task<IReadOnlyList<string>> EraseAsync(int userId, DateTime now, CancellationToken ct)
    {
        // EnableRetryOnFailure means a hand-made transaction has to run inside the execution strategy.
        var strategy = db.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async () =>
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var keys = await db.StoredFiles.Where(f => f.OwnerUserId == userId).Select(f => f.StorageKey).ToListAsync(ct);

            // Live postings are closed first, so none is left open without an owner (as the admin delete does).
            await db.Jobs.Where(j => j.DeletedAt == null && j.Status != JobStatus.Closed && j.Status != JobStatus.Rejected && db.Employers.Any(e => e.Id == j.CompanyId && e.UserId == userId))
                .ExecuteUpdateAsync(set => set.SetProperty(j => j.Status, JobStatus.Closed), ct);
            // The uploaded logo file goes with the account, so no posting may keep pointing at it.
            await db.Jobs.Where(j => j.Logo!.StartsWith(LogoUrl.Prefix) && db.Employers.Any(e => e.Id == j.CompanyId && e.UserId == userId))
                .ExecuteUpdateAsync(set => set.SetProperty(j => j.Logo, (string?)null), ct);
            await db.Employers.Where(e => e.UserId == userId)
                .ExecuteUpdateAsync(set => set.SetProperty(e => e.Phone, (string?)null).SetProperty(e => e.Address, (string?)null).SetProperty(e => e.Description, (string?)null), ct);

            // Notes an erased employer wrote, and notes written about an erased applicant, both go.
            await db.ApplicationNotes.Where(n => n.EmployerId == userId || db.Applications.Any(a => a.Id == n.ApplicationId && a.UserId == userId)).ExecuteDeleteAsync(ct);
            await db.Applications.Where(a => a.UserId == userId).ExecuteUpdateAsync(set => set.SetProperty(a => a.CoverLetter, (string?)null).SetProperty(a => a.CvFileId, (int?)null), ct);
            await db.Messages.Where(m => m.SenderId == userId).ExecuteUpdateAsync(set => set.SetProperty(m => m.Body, "[đã xóa]"), ct);
            await db.SavedJobs.Where(s => s.UserId == userId).ExecuteDeleteAsync(ct);
            await db.SavedSearches.Where(s => s.UserId == userId).ExecuteDeleteAsync(ct);
            await db.CompanyFollows.Where(f => f.UserId == userId).ExecuteDeleteAsync(ct);
            await db.Sessions.Where(s => s.UserId == userId).ExecuteDeleteAsync(ct);
            await db.PushSubscriptions.Where(p => p.UserId == userId).ExecuteDeleteAsync(ct);
            await db.ExternalLogins.Where(l => l.UserId == userId).ExecuteDeleteAsync(ct);
            await db.Totp.Where(t => t.UserId == userId).ExecuteDeleteAsync(ct);
            await db.RecoveryCodes.Where(c => c.UserId == userId).ExecuteDeleteAsync(ct);
            await db.EmailChanges.Where(e => e.UserId == userId).ExecuteDeleteAsync(ct);

            // Tables added after FEAT-06. The user row stays, so no database cascade ever fires for them.
            await db.SeekersOpen.Where(o => o.UserId == userId).ExecuteDeleteAsync(ct);
            await db.SeekerContacts.Where(c => c.SeekerId == userId || c.EmployerId == userId).ExecuteDeleteAsync(ct);
            await db.Notifications.Where(n => n.UserId == userId).ExecuteDeleteAsync(ct);
            await db.SavedJobLists.Where(l => l.UserId == userId).ExecuteDeleteAsync(ct);
            await db.ReminderPreferences.Where(r => r.UserId == userId).ExecuteDeleteAsync(ct);
            await db.RemindersSent.Where(r => r.UserId == userId).ExecuteDeleteAsync(ct);
            await db.Interviews.Where(i => i.EmployerId == userId || db.Applications.Any(a => a.Id == i.ApplicationId && a.UserId == userId)).ExecuteDeleteAsync(ct);
            // The report itself stays for moderation; the reporter's own words do not.
            await db.JobReports.Where(r => r.UserId == userId).ExecuteUpdateAsync(set => set.SetProperty(r => r.Reason, "[đã xóa]"), ct);

            // The row stays (applications and orders point at it) but no longer says who it was. The address is freed.
            await db.Users.Where(u => u.Id == userId).ExecuteUpdateAsync(set => set
                .SetProperty(u => u.FullName, "Tài khoản đã xóa")
                .SetProperty(u => u.Email, "deleted-" + userId + "@deleted.invalid")
                .SetProperty(u => u.PasswordHash, "!")
                .SetProperty(u => u.Phone, (string?)null)
                .SetProperty(u => u.Dob, (DateOnly?)null)
                .SetProperty(u => u.Gender, (string?)null)
                .SetProperty(u => u.Address, (string?)null)
                .SetProperty(u => u.Position, (string?)null)
                .SetProperty(u => u.Experience, (string?)null)
                .SetProperty(u => u.Skills, (string?)null)
                .SetProperty(u => u.Industry, (string?)null)
                .SetProperty(u => u.Bio, (string?)null)
                .SetProperty(u => u.Education, (string?)null)
                .SetProperty(u => u.CvFileId, (int?)null)
                .SetProperty(u => u.AvatarFileId, (int?)null)
                .SetProperty(u => u.Status, UserStatus.Suspended)
                .SetProperty(u => u.DeletedAt, (DateTime?)now), ct);
            await db.StoredFiles.Where(f => f.OwnerUserId == userId).ExecuteDeleteAsync(ct);

            await transaction.CommitAsync(ct);
            return (IReadOnlyList<string>)keys;
        });
    }
}
