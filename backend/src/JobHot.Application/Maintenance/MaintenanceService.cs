using JobHot.Domain;
using JobHot.Application.Notifications;

namespace JobHot.Application.Maintenance;

public interface IMaintenanceRepository
{
    /// <summary>Closes every active posting whose deadline is before <paramref name="today"/>; returns their ids.</summary>
    Task<IReadOnlyList<int>> CloseExpiredJobsAsync(DateOnly today, CancellationToken ct);

    /// <summary>Password-reset rows created before <paramref name="createdBefore"/> that are used up or fully expired.</summary>
    Task<int> DeleteDeadPasswordResetsAsync(DateTime createdBefore, DateTime now, CancellationToken ct);

    /// <summary>Sign-in sessions that expired or were revoked.</summary>
    Task<int> DeleteEndedSessionsAsync(DateTime now, CancellationToken ct);

    /// <summary>E-mail change codes past their expiry.</summary>
    Task<int> DeleteExpiredEmailChangesAsync(DateTime now, CancellationToken ct);
}

public sealed record MaintenanceReport(int JobsClosed, int PasswordResets, int Sessions, int EmailChanges);

/// <summary>The scheduled housekeeping (FEAT-13). Every step is safe to repeat.</summary>
public sealed class MaintenanceService(IMaintenanceRepository repository, TimeProvider clock, INotifier? notifier = null)
{
    /// <summary>Reset rows are kept this long: the per-hour request limit counts them.</summary>
    public static readonly TimeSpan ResetRetention = TimeSpan.FromHours(24);

    public async Task<MaintenanceReport> RunAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        // "Today" as everywhere a deadline is judged: Vietnam, UTC+7 (BUG-18). A posting stays open through its deadline day.
        var today = JobCalendar.DateOf(now);

        // NEW-236: whoever is still waiting on one of these hears about it, as when a person closes a posting (NEW-31).
        var closed = await repository.CloseExpiredJobsAsync(today, ct);
        if (notifier is not null)
            foreach (var jobId in closed) await notifier.JobClosedAsync(jobId);

        return new MaintenanceReport(
            closed.Count,
            await repository.DeleteDeadPasswordResetsAsync(now - ResetRetention, now, ct),
            await repository.DeleteEndedSessionsAsync(now, ct),
            await repository.DeleteExpiredEmailChangesAsync(now, ct));
    }
}
