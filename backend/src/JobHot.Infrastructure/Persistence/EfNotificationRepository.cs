using JobHot.Application.Notifications;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace JobHot.Infrastructure.Persistence;

internal sealed partial class EfNotificationRepository(JobHotDbContext db, ILogger<EfNotificationRepository> logger) : INotificationRepository
{
    public async Task AddAsync(IReadOnlyList<NewNotification> notifications)
    {
        var rows = notifications.Select(n => new NotificationEntity
        {
            UserId = n.UserId, Kind = n.Kind, Subject = n.Subject, Detail = n.Detail, RefId = n.RefId, CreatedAt = n.CreatedAt,
        }).ToList();
        try
        {
            db.Notifications.AddRange(rows);
            await db.SaveChangesAsync(CancellationToken.None);
        }
        catch (Exception exception)
        {
            // The context lives as long as the request: a failed row must not be retried by a later save.
            foreach (var row in rows) db.Entry(row).State = EntityState.Detached;
            LogFailed(exception);
        }
    }

    public Task<ApplicationNotice?> FindApplicationAsync(int userId, int jobId) => Quietly(() => db.Applications.AsNoTracking()
        .Where(a => a.UserId == userId && a.JobId == jobId)
        .Select(a => new ApplicationNotice(a.Id, a.UserId, a.User.Email, a.Job.Title, a.Job.Company,
            a.Job.Employer != null && a.Job.Employer.User.DeletedAt == null ? a.Job.Employer.UserId : (int?)null))
        .SingleOrDefaultAsync(CancellationToken.None));

    public Task<int?> FindApplicantIdAsync(int applicationId) => Quietly(() => db.Applications.AsNoTracking()
        .Where(a => a.Id == applicationId && a.User.DeletedAt == null)
        .Select(a => (int?)a.UserId)
        .SingleOrDefaultAsync(CancellationToken.None));

    public Task<string?> FindJobTitleAsync(int applicationId) => Quietly(() => db.Applications.AsNoTracking()
        .Where(a => a.Id == applicationId)
        .Select(a => (string?)a.Job.Title)
        .SingleOrDefaultAsync(CancellationToken.None));

    public Task<JobNotice?> FindJobAsync(int jobId) => Quietly(() => db.Jobs.AsNoTracking()
        .Where(j => j.Id == jobId && j.DeletedAt == null && j.Employer != null && j.Employer.User.DeletedAt == null)
        .Select(j => new JobNotice(j.Employer!.UserId, j.Title))
        .SingleOrDefaultAsync(CancellationToken.None));

    public async Task<IReadOnlyList<ApplicationNotice>> FindUntoldOfClosedJobAsync(int jobId) => await Quietly<IReadOnlyList<ApplicationNotice>>(async () => await db.Applications.AsNoTracking()
        .Where(a => a.JobId == jobId && (a.Job.Status == JobStatus.Closed || a.Job.Status == JobStatus.Rejected) && a.User.DeletedAt == null
                    && a.Status != ApplicationStatus.Hired && a.Status != ApplicationStatus.Rejected && a.Status != ApplicationStatus.Withdrawn
                    && !db.Notifications.Any(n => n.UserId == a.UserId && n.Kind == NotificationKinds.JobClosed && n.RefId == a.Id))
        .Select(a => new ApplicationNotice(a.Id, a.UserId, a.User.Email, a.Job.Title, a.Job.Company, null))
        .ToListAsync(CancellationToken.None)) ?? [];

    public async Task<IReadOnlyList<int>> FindLiveJobIdsAsync(int employerUserId) => await Quietly<IReadOnlyList<int>>(async () => await db.Jobs.AsNoTracking()
        .Where(j => j.DeletedAt == null && j.Status != JobStatus.Closed && j.Status != JobStatus.Rejected && j.Employer != null && j.Employer.UserId == employerUserId)
        .Select(j => j.Id)
        .ToListAsync(CancellationToken.None)) ?? [];

    public async Task<NotificationPage> ListAsync(int userId, int page, int pageSize, CancellationToken ct)
    {
        var mine = db.Notifications.AsNoTracking().Where(n => n.UserId == userId);
        var total = await mine.CountAsync(ct);
        var unread = await mine.CountAsync(n => n.ReadAt == null, ct);
        var rows = await mine.OrderByDescending(n => n.Id).Skip((page - 1) * pageSize).Take(pageSize)
            .Select(n => new { n.Id, n.Kind, n.Subject, n.Detail, n.RefId, n.CreatedAt, Read = n.ReadAt != null })
            .ToListAsync(ct);
        var items = rows.Select(n => new Notification(n.Id, n.Kind, n.Subject, n.Detail, n.RefId,
            DateTime.SpecifyKind(n.CreatedAt, DateTimeKind.Utc), n.Read)).ToList();
        return new NotificationPage(items, total, unread);
    }

    public Task MarkReadAsync(int userId, IReadOnlyList<int>? ids, DateTime now, CancellationToken ct)
    {
        var mine = db.Notifications.Where(n => n.UserId == userId && n.ReadAt == null);
        if (ids is not null) mine = mine.Where(n => ids.Contains(n.Id));
        return mine.ExecuteUpdateAsync(set => set.SetProperty(n => n.ReadAt, now), ct);
    }

    public Task MarkStatusReadAsync(int userId, IReadOnlyList<int> applicationIds, DateTime now, CancellationToken ct) =>
        Quietly(async () => (int?)await db.Notifications
            .Where(n => n.UserId == userId && n.ReadAt == null && n.Kind == NotificationKinds.ApplicationStatus && n.RefId != null && applicationIds.Contains(n.RefId.Value))
            .ExecuteUpdateAsync(set => set.SetProperty(n => n.ReadAt, now), ct));

    private async Task<T?> Quietly<T>(Func<Task<T?>> query)
    {
        try
        {
            return await query();
        }
        catch (Exception exception)
        {
            LogFailed(exception);
            return default;
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Saving or reading a notification failed.")]
    private partial void LogFailed(Exception exception);
}
