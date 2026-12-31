using JobHot.Application.Reminders;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfReminderRepository(JobHotDbContext db) : IReminderRepository
{
    public async Task<IReadOnlyList<ReminderDue>> DeadlinesAsync(DateOnly from, DateOnly to, CancellationToken ct) =>
        await (from s in db.SavedJobs.AsNoTracking()
               join u in db.Users on s.UserId equals u.Id
               where s.Job.Status == JobStatus.Active && s.Job.DeletedAt == null && s.Job.Deadline >= @from && s.Job.Deadline <= to && u.DeletedAt == null
                     && !db.ReminderPreferences.Any(p => p.UserId == u.Id && !p.Deadlines)
                     && !db.Applications.Any(a => a.UserId == u.Id && a.JobId == s.JobId)
               select new { UserId = u.Id, u.Email, s.JobId, s.Job.Title, s.Job.Deadline })
            .Select(r => new ReminderDue(r.UserId, r.Email, r.JobId, r.Title, r.Deadline))
            .ToListAsync(ct);

    public async Task<IReadOnlyList<ReminderDue>> StaleApplicationsAsync(DateTime appliedBefore, CancellationToken ct) =>
        await db.Applications.AsNoTracking()
            .Where(a => a.Status == ApplicationStatus.New && a.AppliedAt < appliedBefore && a.Job.Status == JobStatus.Active && a.Job.DeletedAt == null
                        && a.Job.Employer != null && a.Job.Employer.User.DeletedAt == null
                        && !db.ReminderPreferences.Any(p => p.UserId == a.Job.Employer.UserId && !p.StaleApplications))
            .Select(a => new ReminderDue(a.Job.Employer!.UserId, a.Job.Employer.User.Email, a.Id, a.Job.Title, null))
            .ToListAsync(ct);

    public async Task<bool> TryClaimAsync(string kind, int refId, int userId, int bucket, DateTime now, CancellationToken ct)
    {
        if (await db.RemindersSent.AnyAsync(r => r.Kind == kind && r.RefId == refId && r.UserId == userId && r.Bucket == bucket, ct)) return false;
        var row = new ReminderSentEntity { Kind = kind, RefId = refId, UserId = userId, Bucket = bucket, SentAt = now };
        db.RemindersSent.Add(row);
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException)
        {
            // Another run claimed it in between.
            db.Entry(row).State = EntityState.Detached;
            return false;
        }
    }

    public async Task<ReminderPreferences> GetPreferencesAsync(int userId, CancellationToken ct) =>
        await db.ReminderPreferences.AsNoTracking().Where(p => p.UserId == userId)
            .Select(p => new ReminderPreferences(p.Deadlines, p.StaleApplications)).SingleOrDefaultAsync(ct)
        ?? new ReminderPreferences(true, true);

    public async Task SavePreferencesAsync(int userId, ReminderPreferences preferences, CancellationToken ct)
    {
        var changed = await db.ReminderPreferences.Where(p => p.UserId == userId)
            .ExecuteUpdateAsync(set => set.SetProperty(p => p.Deadlines, preferences.Deadlines).SetProperty(p => p.StaleApplications, preferences.StaleApplications), ct);
        if (changed > 0) return;
        db.ReminderPreferences.Add(new ReminderPreferenceEntity { UserId = userId, Deadlines = preferences.Deadlines, StaleApplications = preferences.StaleApplications });
        await db.SaveChangesAsync(ct);
    }
}
