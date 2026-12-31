using JobHot.Application.Jobs;
using JobHot.Domain;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class JobListScaleTests
{
    [Theory]
    [InlineData("639040626000000000_42", "2026-01-15T08:30:00", 42)]
    [InlineData("639040626001234567_42", "2026-01-15T08:30:00.1234567", 42)]
    [InlineData("_7", null, 7)]
    public void Cursor_round_trips(string text, string? createdAt, int id)
    {
        Assert.True(JobCursor.TryParse(text, out var cursor));
        Assert.Equal(new JobCursor(createdAt is null ? null : DateTime.Parse(createdAt, System.Globalization.CultureInfo.InvariantCulture), id), cursor);
        Assert.Equal(text, cursor.Encode());
    }

    [Theory]
    [InlineData("")]
    [InlineData("12")]
    [InlineData("639040626000000000_")]
    [InlineData("639040626000000000_-1")]
    [InlineData("639040626000000000_0")]
    [InlineData("99999999999999999999_5")]
    [InlineData("x_5")]
    [InlineData("_5_5")]
    public void Malformed_cursor_is_refused(string text) => Assert.False(JobCursor.TryParse(text, out _));

    [Fact]
    public async Task Stats_are_read_once_a_minute()
    {
        var clock = new FakeClock(new DateTimeOffset(2026, 6, 15, 8, 0, 0, TimeSpan.Zero));
        var cache = new StatsCache(clock);
        var reads = 0;
        Task<SiteStats> Read(CancellationToken _) => Task.FromResult(new SiteStats(++reads, 0, 0));

        Assert.Equal(1, (await cache.GetAsync(Read, CancellationToken.None)).Jobs);
        clock.Advance(StatsCache.Lifetime - TimeSpan.FromSeconds(1));
        Assert.Equal(1, (await cache.GetAsync(Read, CancellationToken.None)).Jobs);
        clock.Advance(TimeSpan.FromSeconds(1));
        Assert.Equal(2, (await cache.GetAsync(Read, CancellationToken.None)).Jobs);
    }
}
