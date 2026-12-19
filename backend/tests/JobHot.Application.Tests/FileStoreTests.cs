using System.Security.Cryptography;
using JobHot.Application.Files;

namespace JobHot.Application.Tests;

/// <summary>MIG-03 part 2: what may enter file storage. The type comes from the bytes; the client's declared type and name decide nothing (SEC-12, NEW-46).</summary>
public sealed class FileStoreTests
{
    private readonly FileStore _store = new(new MemoryStorage());

    [Theory]
    [InlineData("application/pdf", "application/pdf", "pdf")]
    [InlineData("application/msword", "application/msword", "doc")]
    [InlineData("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx")]
    public void A_cv_is_typed_from_its_bytes(string declared, string expected, string extension)
    {
        byte[] bytes = extension switch { "pdf" => Samples.Pdf, "doc" => Samples.Doc, _ => Samples.Docx };

        var result = _store.Prepare(FileKinds.Cv, Samples.DataUrl(declared, bytes), null);

        Assert.True(result.IsSuccess);
        Assert.Equal(expected, result.Value.Metadata.ContentType);
        Assert.Equal("cv." + extension, result.Value.Metadata.OriginalName);
        Assert.Equal(bytes.LongLength, result.Value.Metadata.SizeBytes);
        Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(bytes)), result.Value.Metadata.Sha256);
    }

    [Fact]
    public void The_declared_type_cannot_relabel_the_bytes()
    {
        // declared as a PDF, but the bytes say Word: stored and served as what the bytes are
        var result = _store.Prepare(FileKinds.Cv, Samples.DataUrl("application/pdf", Samples.Doc), "cv.pdf");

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

        var result = _store.Prepare(FileKinds.Cv, Samples.DataUrl("application/pdf", bytes), "cv.pdf");

        Assert.False(result.IsSuccess);
        Assert.Equal("profile.cv_invalid", result.Error.Code);
    }

    [Theory]
    [InlineData("data:application/pdf;base64,@@@")]
    [InlineData("data:text/html;base64,PHNjcmlwdD4=")]
    [InlineData("application/pdf;base64,JVBERi0=")]
    [InlineData("data:application/pdf,%PDF-1.4")]
    public void A_cv_with_a_bad_header_or_bad_base64_is_refused(string dataUrl)
    {
        var result = _store.Prepare(FileKinds.Cv, dataUrl, null);

        Assert.False(result.IsSuccess);
        Assert.Equal("profile.cv_invalid", result.Error.Code);
    }

    [Fact]
    public void An_oversized_cv_is_refused_before_it_is_decoded()
    {
        var huge = "data:application/pdf;base64," + new string('A', 14_000_001);

        var result = _store.Prepare(FileKinds.Cv, huge, null);

        Assert.False(result.IsSuccess);
        Assert.Equal("profile.cv_too_large", result.Error.Code);
    }

    [Fact]
    public void A_cv_file_name_over_255_characters_is_refused_and_the_client_name_is_kept_otherwise()
    {
        Assert.Equal("profile.cv_name_too_long", _store.Prepare(FileKinds.Cv, Samples.DataUrl("application/pdf", Samples.Pdf), new string('a', 256)).Error.Code);
        Assert.Equal("Nguyễn Văn A.pdf", _store.Prepare(FileKinds.Cv, Samples.DataUrl("application/pdf", Samples.Pdf), "  Nguyễn Văn A.pdf ").Value.Metadata.OriginalName);
    }

    [Theory]
    [InlineData("image/png", "image/png", "png")]
    [InlineData("image/jpeg", "image/jpeg", "jpg")]
    [InlineData("image/gif", "image/gif", "gif")]
    [InlineData("image/webp", "image/webp", "webp")]
    public void An_avatar_is_typed_from_its_bytes_and_named_by_the_server(string declared, string expected, string extension)
    {
        byte[] bytes = extension switch { "png" => Samples.Png, "jpg" => Samples.Jpeg, "gif" => Samples.Gif, _ => Samples.Webp };

        var result = _store.Prepare(FileKinds.Avatar, Samples.DataUrl(declared, bytes), "../../etc/passwd");

        Assert.True(result.IsSuccess);
        Assert.Equal(expected, result.Value.Metadata.ContentType);
        Assert.Equal("avatar." + extension, result.Value.Metadata.OriginalName);
    }

    [Theory]
    [InlineData("image/png", "html")]
    [InlineData("image/svg+xml", "html")]
    [InlineData("image/png", "pdf")]
    public void An_avatar_that_is_not_a_raster_image_is_refused(string declared, string what)
    {
        var result = _store.Prepare(FileKinds.Avatar, Samples.DataUrl(declared, what == "pdf" ? Samples.Pdf : Samples.Html), null);

        Assert.False(result.IsSuccess);
        Assert.Equal("profile.avatar_invalid", result.Error.Code);
    }

    [Fact]
    public void Storage_keys_are_32_random_hex_characters_and_never_repeat()
    {
        var keys = Enumerable.Range(0, 50)
            .Select(_ => _store.Prepare(FileKinds.Avatar, Samples.DataUrl("image/png", Samples.Png), null).Value.Metadata.StorageKey)
            .ToList();

        Assert.True(keys.All(AvatarService.IsStorageKey));
        Assert.Equal(50, keys.Distinct().Count());
    }

    [Fact]
    public async Task Nothing_is_written_until_SaveAsync_and_Discard_takes_it_back()
    {
        var storage = new MemoryStorage();
        var store = new FileStore(storage);
        var upload = store.Prepare(FileKinds.Cv, Samples.DataUrl("application/pdf", Samples.Pdf), null).Value;
        Assert.Equal(0, storage.Files.Count);

        await store.SaveAsync(upload, CancellationToken.None);
        Assert.Equal(Samples.Pdf, storage.Files[upload.Metadata.StorageKey]);

        await store.DiscardAsync([upload, null]);
        Assert.Equal(0, storage.Files.Count);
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
