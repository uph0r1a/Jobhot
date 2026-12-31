using JobHot.Application.Files;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfFileCatalog(JobHotDbContext db) : IFileCatalog
{
    public Task<StoredFileInfo?> FindAvatarAsync(string storageKey, CancellationToken ct) =>
        db.StoredFiles.AsNoTracking()
            .Where(f => f.StorageKey == storageKey && f.Kind == FileKinds.Avatar && f.DeletedAt == null)
            .Select(f => new StoredFileInfo(f.StorageKey, f.ContentType, f.OriginalName))
            .FirstOrDefaultAsync(ct);

    public Task<StoredFileInfo?> FindLogoAsync(string storageKey, CancellationToken ct) =>
        db.StoredFiles.AsNoTracking()
            .Where(f => f.StorageKey == storageKey && f.Kind == FileKinds.CompanyLogo && f.DeletedAt == null)
            .Select(f => new StoredFileInfo(f.StorageKey, f.ContentType, f.OriginalName))
            .FirstOrDefaultAsync(ct);
}
