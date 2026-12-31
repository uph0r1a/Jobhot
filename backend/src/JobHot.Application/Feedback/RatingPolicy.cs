using JobHot.Domain;

namespace JobHot.Application.Feedback;

/// <summary>
/// BUG-36: the repeat-vote policy. A browser names its rating with a random id it made up. Sending that id again within <see cref="Window"/> is the
/// same vote: identical content changes nothing, different content replaces it. Nothing here looks at the address, so people behind one network are
/// never treated as one visitor.
/// </summary>
public static class RatingPolicy
{
    public static readonly TimeSpan Window = TimeSpan.FromHours(24);

    /// <summary>What to do with a second submission of an id whose stored rating is the one given.</summary>
    public static RatingSave Repeat(int storedRating, string? storedComment, DateTime? storedAt, int rating, string? comment, DateTime nowUtc)
    {
        if (storedRating == rating && storedComment == comment) return RatingSave.Unchanged;
        return storedAt is { } at && nowUtc - at < Window ? RatingSave.Replaced : RatingSave.Locked;
    }
}
