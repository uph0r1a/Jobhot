using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfApplicationRepository(JobHotDbContext db) : IApplicationRepository
{
    public Task<bool> HasAppliedAsync(int userId, int jobId, CancellationToken ct) =>
        db.Applications.AnyAsync(a => a.UserId == userId && a.JobId == jobId, ct);

    public Task<bool> IsMissingRequiredCvAsync(int userId, int jobId, CancellationToken ct) =>
        db.Jobs.AnyAsync(j => j.Id == jobId && j.RequiresCv && db.Users.Any(u => u.Id == userId && u.CvFileId == null), ct);

    public async Task<bool> TryCreateAsync(int userId, int jobId, CancellationToken ct, string? coverLetter = null)
    {
        if (await HasAppliedAsync(userId, jobId, ct)) return false;

        // The CV on file today is copied onto the application, so what the employer sees does not change when the candidate uploads another one (NEW-20).
        var cvFileId = await db.Users.Where(u => u.Id == userId).Select(u => u.CvFileId).FirstOrDefaultAsync(ct);

        db.Applications.Add(new ApplicationEntity { UserId = userId, JobId = jobId, Status = ApplicationStatus.New, CvFileId = cvFileId, CoverLetter = coverLetter });
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            return false; // the unique (job, user) key caught a concurrent double submit
        }
    }

    public async Task<IReadOnlyList<AppliedJob>> ListForUserAsync(int userId, CancellationToken ct)
    {
        var rows = await db.Applications.AsNoTracking()
            .Where(a => a.UserId == userId)
            .OrderByDescending(a => a.AppliedAt).ThenBy(a => a.Id)
            .Select(a => new AppliedJob(a.Id, a.JobId, a.Status, a.AppliedAt, a.Job.Title, a.Job.Company, a.Job.Location, a.Job.Salary, a.Job.Logo, a.Job.DeletedAt != null || a.Job.Status == JobStatus.Closed || a.Job.Status == JobStatus.Rejected, null, false,
                // The rule of EfMessageRepository.Visible: the link is offered only when the thread behind it opens.
                a.Status != ApplicationStatus.Withdrawn && a.Job.Employer != null && a.Job.Employer.User.DeletedAt == null &&
                a.Job.Employer.User.Status == UserStatus.Active && a.Job.Employer.User.Role == UserRole.Employer))
            .ToListAsync(ct);
        return await WithHistoryAsync(rows, ct);
    }

    public async Task<PagedResult<AppliedJob>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct)
    {
        var rows = db.Applications.AsNoTracking().Where(a => a.UserId == userId);
        var total = await rows.CountAsync(ct);
        var items = await rows
            .OrderByDescending(a => a.AppliedAt).ThenBy(a => a.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(a => new AppliedJob(a.Id, a.JobId, a.Status, a.AppliedAt, a.Job.Title, a.Job.Company, a.Job.Location, a.Job.Salary, a.Job.Logo, a.Job.DeletedAt != null || a.Job.Status == JobStatus.Closed || a.Job.Status == JobStatus.Rejected, null, false,
                // The rule of EfMessageRepository.Visible: the link is offered only when the thread behind it opens.
                a.Status != ApplicationStatus.Withdrawn && a.Job.Employer != null && a.Job.Employer.User.DeletedAt == null &&
                a.Job.Employer.User.Status == UserStatus.Active && a.Job.Employer.User.Role == UserRole.Employer))
            .ToListAsync(ct);

        return new PagedResult<AppliedJob>(await WithHistoryAsync(items, ct), total);
    }

    public async Task<WithdrawOutcome> WithdrawAsync(int userId, int applicationId, DateTime now, CancellationToken ct)
    {
        return await db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            db.ChangeTracker.Clear();
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var mine = db.Applications.Where(a => a.Id == applicationId && a.UserId == userId);
            var rows = await mine.Where(a => a.Status != ApplicationStatus.Withdrawn && a.Status != ApplicationStatus.Hired && a.Status != ApplicationStatus.Rejected)
                .ExecuteUpdateAsync(set => set.SetProperty(a => a.Status, ApplicationStatus.Withdrawn), ct);
            if (rows == 0)
            {
                var status = await mine.Select(a => (ApplicationStatus?)a.Status).FirstOrDefaultAsync(ct);
                return status switch { null => WithdrawOutcome.NotFound, ApplicationStatus.Withdrawn => WithdrawOutcome.Done, _ => WithdrawOutcome.Decided };
            }

            // Their own action, so it is already seen.
            db.ApplicationEvents.Add(new ApplicationEventEntity { ApplicationId = applicationId, Status = ApplicationStatus.Withdrawn.ToDb(), CreatedAt = now, SeenAt = now });
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            return WithdrawOutcome.Done;
        });
    }

    public Task MarkSeenAsync(int userId, IReadOnlyCollection<int> applicationIds, DateTime now, CancellationToken ct) =>
        db.ApplicationEvents
            .Where(e => e.SeenAt == null && applicationIds.Contains(e.ApplicationId) && db.Applications.Any(a => a.Id == e.ApplicationId && a.UserId == userId))
            .ExecuteUpdateAsync(set => set.SetProperty(e => e.SeenAt, now), ct);

    private async Task<List<AppliedJob>> WithHistoryAsync(List<AppliedJob> jobs, CancellationToken ct)
    {
        var ids = jobs.Select(j => j.Id).ToList();
        var events = (await db.ApplicationEvents.AsNoTracking().Where(e => ids.Contains(e.ApplicationId)).OrderBy(e => e.Id).Select(e => new { e.ApplicationId, e.Status, e.CreatedAt, e.SeenAt }).ToListAsync(ct)).ToLookup(e => e.ApplicationId);
        return jobs.Select(j => j with
        {
            History = events[j.Id].Select(e => new ApplicationEvent(DbEnum.ParseApplicationStatus(e.Status), e.CreatedAt)).ToList(),
            Unread = events[j.Id].Any(e => e.SeenAt == null),
        }).ToList();
    }
}
