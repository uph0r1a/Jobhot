using System.Text;
using JobHot.Application.Files;

namespace JobHot.Application.Tests;

/// <summary>Bytes in a dictionary. <see cref="FailWrites"/> simulates a full disk.</summary>
internal sealed class MemoryStorage : IFileStorage
{
    public Dictionary<string, byte[]> Files { get; } = [];

    public bool FailWrites { get; set; }

    public Task WriteAsync(string key, ReadOnlyMemory<byte> content, CancellationToken ct)
    {
        if (FailWrites) throw new IOException("disk full");
        Files[key] = content.ToArray();
        return Task.CompletedTask;
    }

    public Task<byte[]?> ReadAsync(string key, CancellationToken ct) => Task.FromResult(Files.GetValueOrDefault(key));

    public Task DeleteAsync(string key, CancellationToken ct)
    {
        Files.Remove(key);
        return Task.CompletedTask;
    }
}

/// <summary>Smallest byte sequences each detector accepts, and a way to wrap bytes in a data URL.</summary>
internal static class Samples
{
    public static readonly byte[] Pdf = Encoding.ASCII.GetBytes("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF");

    public static readonly byte[] Doc = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0, 0, 0];

    public static readonly byte[] Docx = [0x50, 0x4B, 0x03, 0x04, .. Encoding.ASCII.GetBytes("[Content_Types].xml word/document.xml")];

    public static readonly byte[] PlainZip = [0x50, 0x4B, 0x03, 0x04, .. Encoding.ASCII.GetBytes("readme.txt")];

    public static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];

    public static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10];

    public static readonly byte[] Gif = Encoding.ASCII.GetBytes("GIF89a\x01\x00\x01\x00");

    public static readonly byte[] Webp = [.. "RIFF"u8, 1, 0, 0, 0, .. "WEBP"u8, 0, 0];

    public static readonly byte[] Html = Encoding.ASCII.GetBytes("<script>alert(1)</script>");

    public static string DataUrl(string mime, byte[] bytes) => $"data:{mime};base64,{Convert.ToBase64String(bytes)}";
}
