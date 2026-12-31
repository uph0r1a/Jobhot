using JobHot.Application.Jobs;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class SearchIndexTests
{
    private readonly Clock _clock = new();
    private int _reads;

    private static SearchRow Row(string title) => new(1, title, "ACME", null, "Đà Nẵng", "Full-time", "Senior", null, null, ["Mô tả công việc"], null, null, null, null, null);

    private Task<IReadOnlyList<SearchRow>> Read(CancellationToken ct) => Task.FromResult<IReadOnlyList<SearchRow>>([Row("Kế toán " + ++_reads)]);

    [Fact]
    public async Task The_database_is_read_once_per_lifetime()
    {
        using var index = new SearchIndex(_clock);
        await index.GetAsync(Read, default);
        await index.GetAsync(Read, default);
        Assert.Equal(1, _reads);

        _clock.Now += SearchIndex.Lifetime;
        await index.GetAsync(Read, default);
        Assert.Equal(2, _reads);
    }

    [Fact]
    public async Task Indexed_rows_match_without_accents_and_drop_the_long_texts()
    {
        using var index = new SearchIndex(_clock);
        var rows = await index.GetAsync(Read, default);

        var hits = JobSearch.Run(rows, new SearchRequest("ke toan mo ta", "da nang", null, null, null, null, null, null, null, null, null, 1, 10), [], DateTime.UtcNow);

        Assert.Equal(1, hits.Total);
        Assert.Empty(rows[0].Text);
    }

    [Fact]
    public async Task While_one_request_rebuilds_the_others_get_the_old_copy()
    {
        using var index = new SearchIndex(_clock);
        var first = await index.GetAsync(Read, default);
        _clock.Now += SearchIndex.Lifetime;
        var slow = new TaskCompletionSource<IReadOnlyList<SearchRow>>();

        var rebuilding = index.GetAsync(_ => slow.Task, default);
        var meanwhile = await index.GetAsync(Read, default);
        slow.SetResult([]);

        Assert.Same(first, meanwhile);
        Assert.Empty(await rebuilding);
        Assert.Equal(1, _reads);
    }

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 12, 30, 0, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }
}
