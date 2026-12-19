using System.Text.RegularExpressions;
using JobHot.Application.Files;

namespace JobHot.Infrastructure.Files;

/// <summary>
/// File storage on a local directory (a persistent volume in production). A key is the 32 hex characters <c>FileStore</c> generates and nothing else,
/// so no caller-supplied text ever reaches a path. Files are fanned out by their first two characters and written atomically (temp file, then move),
/// so a reader never sees half a file. To move to object storage later, implement <see cref="IFileStorage"/> again; nothing else changes.
/// </summary>
public sealed partial class LocalDiskFileStorage : IFileStorage
{
    private readonly string _root;

    public LocalDiskFileStorage(string rootPath)
    {
        if (string.IsNullOrWhiteSpace(rootPath)) throw new ArgumentException("A storage directory is required.", nameof(rootPath));

        _root = Path.GetFullPath(rootPath);
        Directory.CreateDirectory(_root);
    }

    public async Task WriteAsync(string key, ReadOnlyMemory<byte> content, CancellationToken ct)
    {
        var path = PathFor(key);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);

        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            await File.WriteAllBytesAsync(temp, content.ToArray(), ct);
            File.Move(temp, path, overwrite: false); // a key is never written twice: it is random
        }
        finally
        {
            if (File.Exists(temp)) File.Delete(temp);
        }
    }

    public async Task<byte[]?> ReadAsync(string key, CancellationToken ct)
    {
        var path = PathFor(key);
        return File.Exists(path) ? await File.ReadAllBytesAsync(path, ct) : null;
    }

    public Task DeleteAsync(string key, CancellationToken ct)
    {
        var path = PathFor(key);
        if (File.Exists(path)) File.Delete(path);
        return Task.CompletedTask;
    }

    private string PathFor(string key)
    {
        if (!Key().IsMatch(key)) throw new ArgumentException("Not a storage key.", nameof(key));
        return Path.Combine(_root, key[..2], key);
    }

    [GeneratedRegex("^[0-9a-f]{32}$", RegexOptions.CultureInvariant, matchTimeoutMilliseconds: 1000)]
    private static partial Regex Key();
}
