using System.Security.Cryptography;
using JobHot.Application.Common;
using JobHot.Application.Files;

namespace JobHot.Application.Tests;

/// <summary>MIG-03 part 2: what may enter file storage. The type comes from the bytes; the client's declared type and name decide nothing (SEC-12, NEW-46).</summary>
public sealed class FileStoreTests
{
    private readonly FileStore _store = new(new MemoryStorage());

    [Theory]
    [InlineData("application/pdf", "pdf")]
    [InlineData("application/msword", "doc")]
    [InlineData("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx")]
    public void A_cv_is_typed_from_its_bytes(string expected, string extension)
    {
        byte[] bytes = extension switch { "pdf" => Samples.Pdf, "doc" => Samples.Doc, _ => Samples.Docx };

        var result = _store.Prepare(FileKinds.Cv, bytes, null);

        Assert.True(result.IsSuccess);
        Assert.Equal(expected, result.Value.Metadata.ContentType);
        Assert.Equal("cv." + extension, result.Value.Metadata.OriginalName);
        Assert.Equal(bytes.LongLength, result.Value.Metadata.SizeBytes);
        Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(bytes)), result.Value.Metadata.Sha256);
    }

    [Fact]
    public void The_file_name_cannot_relabel_the_bytes()
    {
        // named as a PDF, but the bytes say Word: stored and served as what the bytes are
        var result = _store.Prepare(FileKinds.Cv, Samples.Doc, "cv.pdf");

        Assert.True(result.IsSuccess);
        Assert.Equal("application/msword", result.Value.Metadata.ContentType);
    }

    [Theory]
    [InlineData("png")]
    [InlineData("html")]
    [InlineData("plainzip")]
    public void A_cv_that_is_not_a_document_is_refused_whatever_it_is_declared_as(string what)
    {
        var bytes = what switch { "png" => Samples.Png, "html" => Samples.Html, _ => Samples.PlainZip };

        var result = _store.Prepare(FileKinds.Cv, bytes, "cv.pdf");

        Assert.False(result.IsSuccess);
        Assert.Equal("profile.cv_invalid", result.Error.Code);
    }

    [Fact]
    public void A_cv_over_the_cap_is_refused_and_one_at_the_cap_is_not()
    {
        var atCap = new byte[Input.MaxCvBytes];
        Samples.Pdf.CopyTo(atCap, 0);
        var over = new byte[Input.MaxCvBytes + 1];
        Samples.Pdf.CopyTo(over, 0);

        Assert.True(_store.Prepare(FileKinds.Cv, atCap, null).IsSuccess);
        Assert.Equal("profile.cv_too_large", _store.Prepare(FileKinds.Cv, over, null).Error.Code);
    }

    [Fact]
    public void Only_the_last_segment_of_the_client_file_name_is_kept()
    {
        Assert.Equal("cv.pdf", _store.Prepare(FileKinds.Cv, Samples.Pdf, "C:\\Users\\an\\cv.pdf").Value.Metadata.OriginalName);
        Assert.Equal("passwd", _store.Prepare(FileKinds.Cv, Samples.Pdf, "../../etc/passwd").Value.Metadata.OriginalName);
    }

    [Fact]
    public void A_cv_file_name_over_255_characters_is_refused_and_the_client_name_is_kept_otherwise()
    {
        Assert.Equal("profile.cv_name_too_long", _store.Prepare(FileKinds.Cv, Samples.Pdf, new string('a', 256)).Error.Code);
        Assert.Equal("Nguyễn Văn A.pdf", _store.Prepare(FileKinds.Cv, Samples.Pdf, "  Nguyễn Văn A.pdf ").Value.Metadata.OriginalName);
    }

    [Theory]
    [InlineData("image/png", "png")]
    [InlineData("image/jpeg", "jpg")]
    [InlineData("image/gif", "gif")]
    [InlineData("image/webp", "webp")]
    public void An_avatar_is_typed_from_its_bytes_and_named_by_the_server(string expected, string extension)
    {
        byte[] bytes = extension switch { "png" => Samples.Png, "jpg" => Samples.Jpeg, "gif" => Samples.Gif, _ => Samples.Webp };

        var result = _store.Prepare(FileKinds.Avatar, bytes, "../../etc/passwd");

        Assert.True(result.IsSuccess);
        Assert.Equal(expected, result.Value.Metadata.ContentType);
        Assert.Equal("avatar." + extension, result.Value.Metadata.OriginalName);
    }

    [Theory]
    [InlineData("html")]
    [InlineData("pdf")]
    public void An_avatar_that_is_not_a_raster_image_is_refused(string what)
    {
        var result = _store.Prepare(FileKinds.Avatar, what == "pdf" ? Samples.Pdf : Samples.Html, null);

        Assert.False(result.IsSuccess);
        Assert.Equal("profile.avatar_invalid", result.Error.Code);
    }

    [Fact]
    public void Storage_keys_are_32_random_hex_characters_and_never_repeat()
    {
        var keys = Enumerable.Range(0, 50)
            .Select(_ => _store.Prepare(FileKinds.Avatar, Samples.Png, null).Value.Metadata.StorageKey)
            .ToList();

        Assert.True(keys.All(AvatarService.IsStorageKey));
        Assert.Equal(50, keys.Distinct().Count());
    }

    [Fact]
    public async Task Nothing_is_written_until_SaveAsync_and_Discard_takes_it_back()
    {
        var storage = new MemoryStorage();
        var store = new FileStore(storage);
        var upload = store.Prepare(FileKinds.Cv, Samples.Pdf, null).Value;
        Assert.Empty(storage.Files);

        await store.SaveAsync(upload, CancellationToken.None);
        Assert.Equal(Samples.Pdf, storage.Files[upload.Metadata.StorageKey]);

        await store.DiscardAsync([upload, null]);
        Assert.Empty(storage.Files);
    }

    [Theory]
    [InlineData(new byte[] { 0x25, 0x50, 0x44, 0x46, 0x2D }, "application/pdf")]
    [InlineData(new byte[] { 0x25, 0x50, 0x44, 0x46 }, null)]
    [InlineData(new byte[] { }, null)]
    public void The_document_sniffer_needs_the_whole_signature(byte[] bytes, string? expected)
    {
        Assert.Equal(expected, FileSniffer.DetectDocument(bytes)?.ContentType);
    }

    [Fact]
    public void A_truncated_webp_header_is_not_an_image()
    {
        Assert.Null(FileSniffer.DetectImage("RIFF\0\0\0\0WEB"u8));
        Assert.Null(FileSniffer.DetectImage("RIFF\0\0\0\0WAVE"u8));
    }
}
