using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfInterviewRepository(JobHotDbContext db) : IInterviewRepository
{
    public async Task<InterviewContext?> FindAsync(int userId, int applicationId, CancellationToken ct)
    {
        // Same visibility rule as private messages (EfMessageRepository).
        var found = await db.Applications.AsNoTracking().Where(a => a.Id == applicationId &&
                a.Status != ApplicationStatus.Withdrawn && a.Job.Employer != null &&
                a.User.DeletedAt == null && a.User.Status == UserStatus.Active && a.User.Role == UserRole.User &&
                a.Job.Employer.User.DeletedAt == null && a.Job.Employer.User.Status == UserStatus.Active &&
                a.Job.Employer.User.Role == UserRole.Employer && (a.UserId == userId || a.Job.Employer.UserId == userId))
            .Select(a => new { a.UserId, a.Status, a.Job.Title, a.Job.Company, EmployerId = a.Job.Employer!.UserId, Removed = a.Job.DeletedAt != null })
            .SingleOrDefaultAsync(ct);
        if (found == null) return null;

        // A proposal stays with the account that made it, even if the job later moves.
        var row = await db.Interviews.AsNoTracking()
            .Where(i => i.ApplicationId == applicationId && i.EmployerId == found.EmployerId)
            .Select(i => new { i.StartsAt, i.TimeZone, i.DurationMinutes, i.Details, i.Status, i.Revision })
            .SingleOrDefaultAsync(ct);
        var interview = row == null ? null : new Interview(DateTime.SpecifyKind(row.StartsAt, DateTimeKind.Utc), row.TimeZone,
            row.DurationMinutes, row.Details, row.Status, row.Revision);
        return new InterviewContext(found.EmployerId, found.UserId != userId, found.Status, found.Title, found.Company, interview, found.Removed);
    }

    public async Task<bool> SaveAsync(int applicationId, int employerId, Interview interview, int expectedRevision, CancellationToken ct)
    {
        if (expectedRevision > 0)
        {
            return await db.Interviews
                .Where(i => i.ApplicationId == applicationId && i.EmployerId == employerId && i.Revision == expectedRevision)
                .ExecuteUpdateAsync(update => update
                    .SetProperty(i => i.StartsAt, interview.StartsAtUtc)
                    .SetProperty(i => i.TimeZone, interview.TimeZone)
                    .SetProperty(i => i.DurationMinutes, interview.DurationMinutes)
                    .SetProperty(i => i.Details, interview.Details)
                    .SetProperty(i => i.Status, interview.Status)
                    .SetProperty(i => i.Revision, interview.Revision), ct) == 1;
        }

        // A previous hiring account's proposal is replaced, never shown.
        await db.Interviews.Where(i => i.ApplicationId == applicationId && i.EmployerId != employerId).ExecuteDeleteAsync(ct);
        var entity = new InterviewEntity
        {
            ApplicationId = applicationId, EmployerId = employerId, StartsAt = interview.StartsAtUtc, TimeZone = interview.TimeZone,
            DurationMinutes = interview.DurationMinutes, Details = interview.Details, Status = interview.Status, Revision = interview.Revision,
        };
        db.Interviews.Add(entity);
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException)
        {
            // Another first proposal won the primary key.
            db.Entry(entity).State = EntityState.Detached;
            return false;
        }
    }
}
