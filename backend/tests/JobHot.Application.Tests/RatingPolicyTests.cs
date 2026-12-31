using JobHot.Application.Feedback;
using JobHot.Domain;
using Xunit;

namespace JobHot.Application.Tests;

/// <summary>BUG-36: the repeat-vote policy, with the clock passed in.</summary>
public sealed class RatingPolicyTests
{
    private static readonly DateTime First = new(2026, 12, 30, 8, 0, 0, DateTimeKind.Utc);

    private static RatingSave After(TimeSpan later, int rating, string? comment) => RatingPolicy.Repeat(4, "Tốt", First, rating, comment, First + later);

    [Fact]
    public void The_same_content_changes_nothing_however_late() => Assert.Equal(RatingSave.Unchanged, After(TimeSpan.FromDays(9), 4, "Tốt"));

    [Theory]
    [InlineData(5, "Tốt")]
    [InlineData(4, "Rất tốt")]
    [InlineData(4, null)]
    public void New_content_replaces_the_vote_within_a_day(int rating, string? comment) =>
        Assert.Equal(RatingSave.Replaced, After(RatingPolicy.Window - TimeSpan.FromSeconds(1), rating, comment));

    [Fact]
    public void A_day_later_the_stored_vote_is_fixed() => Assert.Equal(RatingSave.Locked, After(RatingPolicy.Window, 1, null));
}
