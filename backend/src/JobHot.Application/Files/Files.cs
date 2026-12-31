using System.Security.Cryptography;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Files;

/// <summary>What a stored file is for. These are the values of <c>stored_files.kind</c> (a CHECK constraint lists the same three).</summary>
public static class FileKinds
{
    public const string Cv = "cv";
    public const string Avatar = "avatar";
    public const string CompanyLogo = "company_logo";
}

/// <summary>The row to write in <c>stored_files</c>. <see cref="StorageKey"/> is random and chosen by the server, never derived from the upload.</summary>
public sealed record NewStoredFile(string Kind, string StorageKey, string OriginalName, string ContentType, long SizeBytes, string Sha256);

/// <summary>A validated upload: what to store in the database and the bytes to put in file storage.</summary>
public sealed record PreparedUpload(NewStoredFile Metadata, byte[] Content);

/// <summary>Bytes by key. The database keeps only metadata (<c>stored_files</c>); the bytes live behind this port (disk today, object storage later).</summary>
public interface IFileStorage
{
    Task WriteAsync(string key, ReadOnlyMemory<byte> content, CancellationToken ct);

    /// <summary><c>null</c> when nothing is stored under the key.</summary>
    Task<byte[]?> ReadAsync(string key, CancellationToken ct);

    Task DeleteAsync(string key, CancellationToken ct);
}

/// <summary>Reads file metadata for the endpoints that serve files by key.</summary>
public interface IFileCatalog
{
    Task<StoredFileInfo?> FindAvatarAsync(string storageKey, CancellationToken ct);

    Task<StoredFileInfo?> FindLogoAsync(string storageKey, CancellationToken ct);
}

/// <summary>Where an avatar is served. The path is part of the API contract: it is what the front end puts into an <c>&lt;img src&gt;</c>.</summary>
public static class AvatarUrl
{
    public const string Prefix = "/api/v1/avatars/";

    public static string For(string storageKey) => Prefix + storageKey;
}

/// <summary>What the first bytes of a file say it is. The client's declared type and file name are never trusted (SEC-12, NEW-46).</summary>
public static class LogoUrl
{
    public const string Prefix = "/api/v1/logos/";

    public static string For(string storageKey) => Prefix + storageKey;
}

public sealed record DetectedFile(string ContentType, string Extension);

public static class FileSniffer
{
    public const string Pdf = "application/pdf";
    public const string Doc = "application/msword";
    public const string Docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    private static ReadOnlySpan<byte> OleHeader => new byte[] { 0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1 };
    private static ReadOnlySpan<byte> ZipHeader => new byte[] { 0x50, 0x4B, 0x03, 0x04 };
    private static ReadOnlySpan<byte> PngHeader => new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A };
    private static ReadOnlySpan<byte> JpegHeader => new byte[] { 0xFF, 0xD8, 0xFF };

    /// <summary>PDF, legacy Word, DOCX. A zip is only a DOCX when it also carries the two parts every DOCX has.</summary>
    public static DetectedFile? DetectDocument(ReadOnlySpan<byte> bytes)
    {
        if (bytes.StartsWith("%PDF-"u8)) return new DetectedFile(Pdf, "pdf");
        if (bytes.StartsWith(OleHeader)) return new DetectedFile(Doc, "doc");
        if (bytes.StartsWith(ZipHeader) && bytes.IndexOf("[Content_Types].xml"u8) >= 0 && bytes.IndexOf("word/"u8) >= 0)
            return new DetectedFile(Docx, "docx");
        return null;
    }

    /// <summary>PNG, JPEG, GIF, WebP. SVG is deliberately not here: it can carry script.</summary>
    public static DetectedFile? DetectImage(ReadOnlySpan<byte> bytes)
    {
        if (bytes.StartsWith(PngHeader)) return new DetectedFile("image/png", "png");
        if (bytes.StartsWith(JpegHeader)) return new DetectedFile("image/jpeg", "jpg");
        if (bytes.StartsWith("GIF87a"u8) || bytes.StartsWith("GIF89a"u8)) return new DetectedFile("image/gif", "gif");
        if (bytes.Length >= 12 && bytes[..4].SequenceEqual("RIFF"u8) && bytes.Slice(8, 4).SequenceEqual("WEBP"u8)) return new DetectedFile("image/webp", "webp");
        return null;
    }
}

/// <summary>
/// The one way an upload enters the system: size cap, magic-byte check, metadata. The bytes arrive as a file (multipart/form-data, API-06), never as
/// text inside JSON. Nothing is written until the whole request has been validated (<see cref="SaveAsync"/>), and a failed database write can hand the
/// bytes back (<see cref="DiscardAsync"/>).
/// </summary>
public sealed class FileStore(IFileStorage storage)
{
    /// <summary>Validates an upload. Failures carry the stable code of the field that was sent (CV or avatar).</summary>
    public Result<PreparedUpload> Prepare(string kind, byte[] content, string? originalName)
    {
        var isCv = kind == FileKinds.Cv;
        var invalid = new Error(ErrorKind.Validation, isCv ? "profile.cv_invalid" : "profile.avatar_invalid", isCv ? "Định dạng CV không hợp lệ." : "Ảnh đại diện không hợp lệ.");

        if (isCv && content.Length > Input.MaxCvBytes) return new Error(ErrorKind.Validation, "profile.cv_too_large", "File CV quá lớn.");
        if (!isCv && content.Length > Input.MaxAvatarBytes) return invalid;
        if (kind == FileKinds.CompanyLogo) invalid = new Error(ErrorKind.Validation, "company.logo_invalid", "Logo phải là ảnh PNG, JPEG, WebP hoặc GIF, không quá 2 MB.");

        var detected = isCv ? FileSniffer.DetectDocument(content) : FileSniffer.DetectImage(content);
        if (detected is null) return invalid;

        // Only the last segment of the client's name is kept: it is shown to people and offered as the download name, never used as a path.
        var baseName = originalName?[(originalName.LastIndexOfAny(['/', '\\']) + 1)..];
        var name = isCv ? Input.CleanOrNull(baseName) ?? "cv." + detected.Extension : (kind == FileKinds.CompanyLogo ? "logo." : "avatar.") + detected.Extension;
        if (name.Length > 255) return new Error(ErrorKind.Validation, "profile.cv_name_too_long", "Tên file CV quá dài.");

        var metadata = new NewStoredFile(kind, NewKey(), name, detected.ContentType, content.LongLength, Convert.ToHexStringLower(SHA256.HashData(content)));
        return Result<PreparedUpload>.Success(new PreparedUpload(metadata, content));
    }

    public async Task SaveAsync(PreparedUpload upload, CancellationToken ct) =>
        await storage.WriteAsync(upload.Metadata.StorageKey, upload.Content, ct);

    /// <summary>Best effort: it runs on a failure path, so it must not hide the original error.</summary>
    public async Task DiscardAsync(IEnumerable<PreparedUpload?> uploads)
    {
        foreach (var upload in uploads)
        {
            if (upload is null) continue;
            try
            {
                await storage.DeleteAsync(upload.Metadata.StorageKey, CancellationToken.None);
            }
            catch (Exception)
            {
                // an orphaned file is harmless; the purge job (TODO) removes files no row points at
            }
        }
    }

    /// <summary>128 random bits as 32 lower-case hex characters: unguessable, so an avatar URL can be public.</summary>
    private static string NewKey() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
}

/// <summary>
/// Stores one uploaded file and makes it the account's current CV or avatar (API-06). Bytes first, then the row that points at them; when the row cannot
/// be written the bytes are taken back.
/// </summary>
public sealed class AccountFileService(IUserRepository users, FileStore files)
{
    public Task<Result<Unit>> SetCvAsync(int userId, byte[] content, string? fileName, CancellationToken ct) => SetAsync(userId, FileKinds.Cv, content, fileName, ct);

    public Task<Result<Unit>> SetAvatarAsync(int userId, byte[] content, CancellationToken ct) => SetAsync(userId, FileKinds.Avatar, content, null, ct);

    private async Task<Result<Unit>> SetAsync(int userId, string kind, byte[] content, string? fileName, CancellationToken ct)
    {
        var prepared = files.Prepare(kind, content, fileName);
        if (!prepared.IsSuccess) return prepared.Error;

        await files.SaveAsync(prepared.Value, ct);

        bool attached;
        try
        {
            attached = await users.AttachFileAsync(userId, prepared.Value.Metadata, ct);
        }
        catch (Exception)
        {
            await files.DiscardAsync([prepared.Value]);
            throw;
        }

        if (attached) return Result<Unit>.Success(default);

        await files.DiscardAsync([prepared.Value]);
        return new Error(ErrorKind.NotFound, "profile.not_found", "Không tìm thấy thông tin người dùng.");
    }
}

public sealed record AvatarContent(byte[] Content, string ContentType);

/// <summary>Serves an avatar by its random storage key. Avatars are public by design; CVs never go through here.</summary>
public sealed class AvatarService(IFileCatalog catalog, IFileStorage storage)
{
    private static readonly Error NotFound = new(ErrorKind.NotFound, "avatar.not_found", "Không tìm thấy ảnh.");

    public async Task<Result<AvatarContent>> GetAsync(string? key, CancellationToken ct)
    {
        if (!IsStorageKey(key)) return NotFound;

        var info = await catalog.FindAvatarAsync(key!, ct);
        if (info is null) return NotFound;

        var bytes = await storage.ReadAsync(info.StorageKey, ct);
        return bytes is null ? NotFound : Result<AvatarContent>.Success(new AvatarContent(bytes, info.ContentType));
    }

    public static bool IsStorageKey(string? key) =>
        key is { Length: 32 } && key.All(c => c is (>= '0' and <= '9') or (>= 'a' and <= 'f'));
}

/// <summary>FEAT-09: the logo of an employer's company. Public once uploaded, like an avatar.</summary>
public sealed class CompanyLogoService(IEmployerRepository employers, IFileCatalog catalog, IFileStorage storage, FileStore files)
{
    private static readonly Error NoCompany = new(ErrorKind.NotFound, "company.not_found", "Hãy lưu thông tin công ty trước khi tải logo.");
    private static readonly Error NoLogo = new(ErrorKind.NotFound, "logo.not_found", "Không tìm thấy ảnh.");

    public async Task<Result<Unit>> SetAsync(int employerId, byte[] content, CancellationToken ct)
    {
        var prepared = files.Prepare(FileKinds.CompanyLogo, content, null);
        if (!prepared.IsSuccess) return prepared.Error;

        await files.SaveAsync(prepared.Value, ct);
        var attached = false;
        try
        {
            attached = await employers.SetLogoAsync(employerId, prepared.Value.Metadata, ct);
        }
        finally
        {
            if (!attached) await files.DiscardAsync([prepared.Value]);
        }

        return attached ? Result<Unit>.Success(default) : NoCompany;
    }

    public async Task<Result<Unit>> RemoveAsync(int employerId, CancellationToken ct) =>
        await employers.SetLogoAsync(employerId, null, ct) ? Result<Unit>.Success(default) : NoCompany;

    public async Task<Result<AvatarContent>> GetAsync(string? key, CancellationToken ct)
    {
        if (!AvatarService.IsStorageKey(key)) return NoLogo;

        var info = await catalog.FindLogoAsync(key!, ct);
        if (info is null) return NoLogo;

        var bytes = await storage.ReadAsync(info.StorageKey, ct);
        return bytes is null ? NoLogo : Result<AvatarContent>.Success(new AvatarContent(bytes, info.ContentType));
    }
}
