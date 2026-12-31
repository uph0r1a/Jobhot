using JobHot.Domain;
using JobHot.Application.Notifications;

namespace JobHot.Application.Reminders;

public sealed record ReminderPreferences(bool Deadlines, bool StaleApplications);

/// <summary>A saved job closing soon (<paramref name="RefId"/> = job), or an application still new (<paramref name="RefId"/> = application).</summary>
public sealed record ReminderDue(int UserId, string Email, int RefId, string JobTitle, DateOnly? Deadline);

public interface IReminderRepository
{
    /// <summary>Saved, active, not yet applied-to jobs with a deadline in the range, for people who want these reminders.</summary>
    Task<IReadOnlyList<ReminderDue>> DeadlinesAsync(DateOnly from, DateOnly to, CancellationToken ct);

    /// <summary>Applications still new since before the instant, one row per employer to tell.</summary>
    Task<IReadOnlyList<ReminderDue>> StaleApplicationsAsync(DateTime appliedBefore, CancellationToken ct);

    /// <summary>True only the first time for this combination.</summary>
    Task<bool> TryClaimAsync(string kind, int refId, int userId, int bucket, DateTime now, CancellationToken ct);

    Task<ReminderPreferences> GetPreferencesAsync(int userId, CancellationToken ct);
    Task SavePreferencesAsync(int userId, ReminderPreferences preferences, CancellationToken ct);
}

public interface IReminderMailer
{
    Task SendAsync(string toEmail, string kind, string jobTitle, int days, CancellationToken ct);
}

/// <summary>NEW-125. A deadline is a date, and the posting stays open to the end of it in Vietnam (UTC+7).</summary>
public sealed class ReminderService(IReminderRepository repository, INotificationRepository notifications, IReminderMailer mailer, TimeProvider clock)
{
    public const string Deadline = "deadline.soon";
    public const string Stale = "application.stale";
    public const int StaleDays = 5;

    public Task<ReminderPreferences> GetPreferencesAsync(int userId, CancellationToken ct) => repository.GetPreferencesAsync(userId, ct);

    public Task SavePreferencesAsync(int userId, ReminderPreferences preferences, CancellationToken ct) => repository.SavePreferencesAsync(userId, preferences, ct);

    /// <summary>Safe to repeat: each reminder is claimed before it is sent. Returns how many were sent.</summary>
    public async Task<int> RunAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var today = JobCalendar.DateOf(now);
        var sent = 0;

        foreach (var due in await repository.DeadlinesAsync(today.AddDays(1), today.AddDays(3), ct))
        {
            var left = due.Deadline!.Value.DayNumber - today.DayNumber;
            // The bucket holds the date too, so a moved deadline is announced again. A missed run is made up the next day.
            var bucket = (due.Deadline.Value.DayNumber * 10) + (left <= 1 ? 1 : 3);
            sent += await Send(Deadline, due, bucket, left, now, ct);
        }

        foreach (var due in await repository.StaleApplicationsAsync(now.AddDays(-StaleDays), ct))
            sent += await Send(Stale, due, 0, StaleDays, now, ct);

        return sent;
    }

    private async Task<int> Send(string kind, ReminderDue due, int bucket, int days, DateTime now, CancellationToken ct)
    {
        if (!await repository.TryClaimAsync(kind, due.RefId, due.UserId, bucket, now, ct)) return 0;
        await notifications.AddAsync([new NewNotification(due.UserId, kind, due.JobTitle, days.ToString(System.Globalization.CultureInfo.InvariantCulture), due.RefId, now)]);
        await mailer.SendAsync(due.Email, kind, due.JobTitle, days, ct);
        return 1;
    }
}
