using JobHot.Application.Common;
using JobHot.Application.Files;
using JobHot.Domain;

namespace JobHot.Application.Tests;

/// <summary>MIG-03 part 2: avatars are public but only by their 32-hex random key; nothing else reaches the catalog or the disk.</summary>
public sealed class AvatarServiceTests
{
    private const string Key = "0123456789abcdef0123456789abcdef";

    private readonly MemoryStorage _storage = new();
    private readonly Catalog _catalog = new();
    private readonly AvatarService _service;

    public AvatarServiceTests()
    {
        _service = new AvatarService(_catalog, _storage);
    }

    [Fact]
    public async Task A_known_avatar_is_returned_with_its_stored_type()
    {
        _catalog.Known = new StoredFileInfo(Key, "image/png", "avatar.png");
        _storage.Files[Key] = Samples.Png;

        var result = await _service.GetAsync(Key, CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("image/png", result.Value.ContentType);
        Assert.Equal(Samples.Png, result.Value.Content);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("0123456789ABCDEF0123456789ABCDEF")]
    [InlineData("0123456789abcdef0123456789abcde")]
    [InlineData("0123456789abcdef0123456789abcdefg")]
    [InlineData("../../../../etc/passwd")]
    [InlineData("0123456789abcdef0123456789abcde/")]
    public async Task A_key_that_is_not_32_lower_case_hex_never_reaches_the_catalog(string? key)
    {
        var result = await _service.GetAsync(key, CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal(ErrorKind.NotFound, result.Error.Kind);
        Assert.Equal(0, _catalog.Lookups);
    }

    [Fact]
    public async Task An_unknown_key_and_a_row_without_bytes_are_both_not_found()
    {
        Assert.Equal(ErrorKind.NotFound, (await _service.GetAsync(Key, CancellationToken.None)).Error.Kind);

        _catalog.Known = new StoredFileInfo(Key, "image/png", "avatar.png");
        Assert.Equal(ErrorKind.NotFound, (await _service.GetAsync(Key, CancellationToken.None)).Error.Kind);
    }

    private sealed class Catalog : IFileCatalog
    {
    public Task<StoredFileInfo?> FindLogoAsync(string storageKey, CancellationToken ct) => Task.FromResult<StoredFileInfo?>(null);
        public StoredFileInfo? Known { get; set; }

        public int Lookups { get; private set; }

        public Task<StoredFileInfo?> FindAvatarAsync(string storageKey, CancellationToken ct)
        {
            Lookups++;
            return Task.FromResult(Known is not null && Known.StorageKey == storageKey ? Known : null);
        }
    }
}
