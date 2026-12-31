namespace JobHot.Application.Jobs;

/// <summary>
/// NEW-238: one folded copy of the open postings for all searches, rebuilt at most every <see cref="Lifetime"/> and by one request at a time,
/// so anonymous traffic cannot make the database send every posting over and over. A singleton. A new or edited posting shows up within the
/// lifetime; a withdrawn one is never shown, because the page's rows are read fresh.
/// </summary>
public sealed class SearchIndex(TimeProvider clock) : IDisposable
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(30);
    private readonly SemaphoreSlim _gate = new(1, 1);
    private Entry? _entry;

    private sealed record Entry(IReadOnlyList<SearchRow> Rows, DateTimeOffset Until);

    public async Task<IReadOnlyList<SearchRow>> GetAsync(Func<CancellationToken, Task<IReadOnlyList<SearchRow>>> read, CancellationToken ct)
    {
        var entry = Volatile.Read(ref _entry);
        if (entry is not null && clock.GetUtcNow() < entry.Until) return entry.Rows;

        // While someone else rebuilds, the old copy is served; only the very first searches wait.
        if (!await _gate.WaitAsync(entry is null ? Timeout.Infinite : 0, ct)) return entry!.Rows;
        try
        {
            entry = Volatile.Read(ref _entry);
            if (entry is not null && clock.GetUtcNow() < entry.Until) return entry.Rows;

            var started = clock.GetUtcNow();
            // Not the caller's token: a visitor who leaves must not throw the rebuild away for everyone.
            var rows = JobSearch.Index(await read(CancellationToken.None));
            Volatile.Write(ref _entry, new Entry(rows, started + Lifetime));
            return rows;
        }
        finally
        {
            _gate.Release();
        }
    }

    public void Dispose() => _gate.Dispose();
}
