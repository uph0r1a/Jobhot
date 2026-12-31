using System.Globalization;

namespace JobHot.Application.Jobs;

/// <summary>
/// NEW-108: where one page of the public list ended, for keyset paging on <c>(created_at, id)</c>, newest first. The next page is everything after that
/// row, so a deep page costs the same as the first and a posting added meanwhile does not repeat a row. Opaque to clients.
/// </summary>
public sealed record JobCursor(DateTime? CreatedAt, int Id)
{
    public string Encode() => $"{CreatedAt?.Ticks.ToString(CultureInfo.InvariantCulture)}_{Id.ToString(CultureInfo.InvariantCulture)}";

    public static bool TryParse(string value, out JobCursor cursor)
    {
        cursor = new JobCursor(null, 0);
        var parts = value.Split('_');
        if (parts.Length != 2 || !int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var id) || id <= 0) return false;

        DateTime? createdAt = null;
        if (parts[0].Length > 0)
        {
            // Ticks, so no precision is lost: a truncated time would skip rows posted in the same second.
            if (!long.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var ticks) || ticks > DateTime.MaxValue.Ticks) return false;
            createdAt = new DateTime(ticks);
        }

        cursor = new JobCursor(createdAt, id);
        return true;
    }
}
