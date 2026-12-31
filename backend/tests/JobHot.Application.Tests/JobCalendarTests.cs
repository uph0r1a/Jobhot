using JobHot.Domain;
using Xunit;

namespace JobHot.Application.Tests;

/// <summary>NEW-107: the open / closed boundary, on a clock that stands still.</summary>
public sealed class JobCalendarTests
{
    private static readonly DateOnly Deadline = new(2026, 6, 15);

    [Theory]
    [InlineData("2026-06-15T16:59:59Z", true)] // 23:59:59 in Vietnam on the closing day
    [InlineData("2026-06-15T17:00:00Z", false)] // midnight there: the next day
    public void A_posting_is_open_through_the_end_of_its_deadline_in_Vietnam(string now, bool open)
    {
        var today = JobCalendar.Today(new FakeClock(DateTimeOffset.Parse(now, System.Globalization.CultureInfo.InvariantCulture)));

        Assert.Equal(open, JobCalendar.IsOpen(JobStatus.Active, Deadline, today));
    }

    [Fact]
    public void Only_a_published_posting_is_open_and_one_without_a_deadline_stays_open()
    {
        Assert.True(JobCalendar.IsOpen(JobStatus.Active, null, Deadline));
        Assert.False(JobCalendar.IsOpen(JobStatus.Pending, null, Deadline));
        Assert.False(JobCalendar.IsOpen(JobStatus.Closed, Deadline, Deadline));
    }

    // BUG-16: the same numbers as `daysLeft` in src/lib/format.ts.
    [Theory]
    [InlineData(20, 0)]
    [InlineData(21, 1)]
    [InlineData(23, 3)]
    public void Days_left_counts_the_deadline_day(int deadlineDay, int expected) =>
        Assert.Equal(expected, JobCalendar.DaysLeft(new DateOnly(2026, 12, deadlineDay), new DateOnly(2026, 12, 21)));

    [Fact]
    public void Without_a_deadline_there_is_no_count() => Assert.Null(JobCalendar.DaysLeft(null, new DateOnly(2026, 12, 21)));

    [Fact]
    public void The_day_changes_at_midnight_in_Vietnam()
    {
        Assert.Equal(new DateOnly(2026, 12, 21), JobCalendar.DateOf(new DateTime(2026, 12, 21, 16, 59, 59, DateTimeKind.Utc)));
        Assert.Equal(new DateOnly(2026, 12, 22), JobCalendar.DateOf(new DateTime(2026, 12, 21, 17, 0, 0, DateTimeKind.Utc)));
    }
}
