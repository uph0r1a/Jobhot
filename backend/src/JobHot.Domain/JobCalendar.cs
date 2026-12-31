namespace JobHot.Domain;

/// <summary>
/// NEW-107: when a posting is open. A deadline is a calendar date in Vietnam (UTC+7, no daylight saving) and the posting is open through the end of that
/// day. The clock is passed in, so a test can hold it still.
/// </summary>
public static class JobCalendar
{
    /// <summary>Vietnam's offset from UTC. BUG-16: the only place it is written; every "today" and every day boundary comes from here.</summary>
    public static readonly TimeSpan Offset = TimeSpan.FromHours(7);

    /// <summary>The Vietnamese calendar date of a UTC instant.</summary>
    public static DateOnly DateOf(DateTime utc) => DateOnly.FromDateTime(utc + Offset);

    public static DateOnly Today(TimeProvider clock) => DateOf(clock.GetUtcNow().UtcDateTime);

    /// <summary>
    /// Days left to apply, counting today: 1 on the deadline day itself, 0 once it has passed, null without a deadline. The same numbers as
    /// <c>daysLeft</c> in <c>src/lib/format.ts</c>.
    /// </summary>
    public static int? DaysLeft(DateOnly? deadline, DateOnly today) =>
        deadline is { } last ? Math.Max(0, last.DayNumber - today.DayNumber + 1) : null;

    /// <summary>Published, and not past its deadline. A posting without a deadline stays open.</summary>
    public static bool IsOpen(JobStatus status, DateOnly? deadline, DateOnly today) => status == JobStatus.Active && (deadline is null || deadline >= today);
}
