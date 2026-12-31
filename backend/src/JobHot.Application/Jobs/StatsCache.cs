using JobHot.Domain;

namespace JobHot.Application.Jobs;

/// <summary>
/// NEW-108: the landing page's three numbers cost three counts over the whole table, so they are read at most once a minute per process. A singleton;
/// two requests that arrive on an expired value may both read, which is harmless.
/// </summary>
public sealed class StatsCache(TimeProvider clock)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(60);
    private Entry? _entry;

    private sealed record Entry(SiteStats Value, DateTimeOffset Until);

    public async Task<SiteStats> GetAsync(Func<CancellationToken, Task<SiteStats>> read, CancellationToken ct)
    {
        var entry = Volatile.Read(ref _entry);
        if (entry is not null && clock.GetUtcNow() < entry.Until) return entry.Value;

        var value = await read(ct);
        Volatile.Write(ref _entry, new Entry(value, clock.GetUtcNow() + Lifetime));
        return value;
    }
}
