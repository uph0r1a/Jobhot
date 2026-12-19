using JobHot.Infrastructure.Files;

namespace JobHot.Infrastructure.Tests;

/// <summary>MIG-03 part 2: the real file storage on a real (temporary) directory. Needs no database.</summary>
public sealed class LocalDiskFileStorageTests : IDisposable
{
    private const string Key = "00112233445566778899aabbccddeeff";

    private readonly string _root = Path.Combine(Path.GetTempPath(), "jobhot-files-" + Guid.NewGuid().ToString("N"));
    private readonly LocalDiskFileStorage _storage;

    public LocalDiskFileStorageTests()
    {
        _storage = new LocalDiskFileStorage(_root);
    }

    public void Dispose()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }

    [Fact]
    public async Task Bytes_written_are_the_bytes_read_back()
    {
        byte[] content = [1, 2, 3, 0, 255, 128];

        await _storage.WriteAsync(Key, content, CancellationToken.None);

        Assert.Equal(content, await _storage.ReadAsync(Key, CancellationToken.None));
    }

    [Fact]
    public async Task A_file_lives_in_a_two_character_fan_out_directory_and_leaves_no_temp_file()
    {
        await _storage.WriteAsync(Key, new byte[] { 9 }, CancellationToken.None);

        Assert.True(File.Exists(Path.Combine(_root, "00", Key)));
        Assert.Empty(Directory.GetFiles(Path.Combine(_root, "00")).Where(f => f.EndsWith(".tmp", StringComparison.Ordinal)).ToList());
    }

    [Fact]
    public async Task A_missing_key_reads_as_null_and_deleting_it_is_not_an_error()
    {
        Assert.Null(await _storage.ReadAsync(Key, CancellationToken.None));

        await _storage.DeleteAsync(Key, CancellationToken.None);
    }

    [Fact]
    public async Task Delete_removes_the_bytes()
    {
        await _storage.WriteAsync(Key, new byte[] { 1 }, CancellationToken.None);

        await _storage.DeleteAsync(Key, CancellationToken.None);

        Assert.Null(await _storage.ReadAsync(Key, CancellationToken.None));
    }

    [Fact]
    public async Task A_key_is_never_overwritten()
    {
        await _storage.WriteAsync(Key, new byte[] { 1 }, CancellationToken.None);

        await Assert.ThrowsAsync<IOException>(() => _storage.WriteAsync(Key, new byte[] { 2 }, CancellationToken.None));

        Assert.Equal(new byte[] { 1 }, await _storage.ReadAsync(Key, CancellationToken.None));
        Assert.Empty(Directory.GetFiles(Path.Combine(_root, "00")).Where(f => f.EndsWith(".tmp", StringComparison.Ordinal)).ToList());
    }

    [Theory]
    [InlineData("../../etc/passwd")]
    [InlineData("..")]
    [InlineData("")]
    [InlineData("00112233445566778899AABBCCDDEEFF")]
    [InlineData("00112233445566778899aabbccddeef")]
    [InlineData("00112233445566778899aabbccddeeff/../x")]
    [InlineData("00112233445566778899aabbccddeeff\0")]
    public async Task Only_the_32_hex_keys_the_application_generates_reach_the_file_system(string key)
    {
        await Assert.ThrowsAsync<ArgumentException>(() => _storage.WriteAsync(key, new byte[] { 1 }, CancellationToken.None));
        await Assert.ThrowsAsync<ArgumentException>(() => _storage.ReadAsync(key, CancellationToken.None));
        await Assert.ThrowsAsync<ArgumentException>(() => _storage.DeleteAsync(key, CancellationToken.None));
    }

    [Fact]
    public void A_storage_directory_is_required()
    {
        Assert.True(Throws(() => new LocalDiskFileStorage("  ")));
    }

    private static bool Throws(Action action)
    {
        try
        {
            action();
            return false;
        }
        catch (ArgumentException)
        {
            return true;
        }
    }
}
