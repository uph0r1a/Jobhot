using System.Data;
using System.Linq.Expressions;
using JobHot.Application.Abstractions;
using JobHot.Application.Files;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfUserRepository(JobHotDbContext db) : IUserRepository
{
    public Task<User?> FindByEmailAsync(string email, CancellationToken ct) =>
        db.Users.AsNoTracking().Where(u => u.Email == email && u.DeletedAt == null).Select(ToUser).FirstOrDefaultAsync(ct);

    public Task<User?> FindByIdAsync(int id, CancellationToken ct) =>
        db.Users.AsNoTracking().Where(u => u.Id == id && u.DeletedAt == null).Select(ToUser).FirstOrDefaultAsync(ct);

    public Task<bool> EmailExistsAsync(string email, CancellationToken ct) => db.Users.AnyAsync(u => u.Email == email, ct);

    public async Task<int?> CreateAsync(NewUser user, CancellationToken ct)
    {
        var entity = new UserEntity
        {
            FullName = user.FullName,
            Email = user.Email,
            PasswordHash = user.PasswordHash,
            Role = user.Role,
            Status = UserStatus.Active,
            ConsentVersion = user.ConsentVersion,
            ConsentAt = user.ConsentAtUtc,
        };

        // The avatar's metadata row is inserted with the user in the same SaveChanges (the bytes are already in file storage).
        if (user.AvatarFile is not null) entity.AvatarFile = ToEntity(user.AvatarFile);

        // The company profile of an employer is its own row (patch 004); an employer's users.industry is not written.
        // One SaveChanges = one transaction: an employer account never exists without its company row.
        if (user.Role == UserRole.Employer)
        {
            var now = DateTime.UtcNow;
            entity.Employer = new EmployerEntity { Name = user.Company, Industry = user.Industry, CreatedAt = now, UpdatedAt = now };
        }
        else
        {
            entity.Industry = user.Industry;
        }

        db.Users.Add(entity);

        try
        {
            await db.SaveChangesAsync(ct);

            // The file row could not name its owner before the user existed (users and stored_files point at each other).
            if (entity.AvatarFile is { } avatar)
                await db.StoredFiles.Where(f => f.Id == avatar.Id).ExecuteUpdateAsync(setters => setters.SetProperty(f => f.OwnerUserId, (int?)entity.Id), ct);

            return entity.Id;
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            return null;
        }
    }

    public Task<AccountState?> GetAccountStateAsync(int id, CancellationToken ct) =>
        db.Users.AsNoTracking().Where(u => u.Id == id && u.DeletedAt == null).Select(u => new AccountState(u.Id, u.Role, u.Status, u.PasswordChangedAt)).FirstOrDefaultAsync(ct);

    public Task<SeekerProfile?> GetSeekerProfileAsync(int id, CancellationToken ct) =>
        db.Users.AsNoTracking().Where(u => u.Id == id && u.DeletedAt == null)
            .Select(u => new SeekerProfile(u.Id, u.FullName, u.Email, u.Phone, u.Dob, u.Gender, u.Address, u.Position, u.Experience, u.Skills, u.Industry, u.Bio, u.Education,
                u.AvatarFile != null ? AvatarUrl.Prefix + u.AvatarFile.StorageKey : null,
                u.CvFile != null ? u.CvFile.OriginalName : null))
            .FirstOrDefaultAsync(ct);

    public Task<bool> EmailUsedByOtherAsync(string email, int exceptUserId, CancellationToken ct) =>
        db.Users.AnyAsync(u => u.Email == email && u.Id != exceptUserId, ct);

    public async Task<bool> UpdateSeekerProfileAsync(int id, SeekerProfileUpdate update, CancellationToken ct)
    {
        // "Update without loading": attach a stub and mark only the columns being written, so nothing else in the row
        // is read or rewritten.
        var stub = new UserEntity
        {
            Id = id,
            FullName = update.FullName,
            Phone = update.Phone,
            Dob = update.Dob,
            Gender = update.Gender,
            Address = update.Address,
            Position = update.Position,
            Experience = update.Experience,
            Skills = update.Skills,
            Industry = update.Industry,
            Bio = update.Bio,
        };
        db.Users.Attach(stub);
        var entry = db.Entry(stub);

        if (update.Education is not null)
        {
            stub.Education = update.Education.Length == 0 ? null : update.Education;
            entry.Property(u => u.Education).IsModified = true;
        }

        foreach (var column in new[]
        {
            nameof(UserEntity.FullName), nameof(UserEntity.Phone), nameof(UserEntity.Dob), nameof(UserEntity.Gender), nameof(UserEntity.Address),
            nameof(UserEntity.Position), nameof(UserEntity.Experience), nameof(UserEntity.Skills), nameof(UserEntity.Industry), nameof(UserEntity.Bio),
        })
        {
            entry.Property(column).IsModified = true;
        }

        if (update.Email is not null)
        {
            stub.Email = update.Email;
            entry.Property(nameof(UserEntity.Email)).IsModified = true;
        }

        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            return false; // no row matched: the user does not exist
        }
    }

    public async Task<bool> AttachFileAsync(int userId, NewStoredFile file, CancellationToken ct)
    {
        if (!await db.Users.AnyAsync(u => u.Id == userId && u.DeletedAt == null, ct)) return false;

        // A new file replaces the current one. The metadata row is inserted and the user's link updated in this one SaveChanges (no user column is read);
        // the old file's row and bytes are kept (an application may still point at the old CV, NEW-20; a purge job removes unreferenced files later).
        var stub = new UserEntity { Id = userId };
        db.Users.Attach(stub);

        var entity = ToEntity(file, userId);
        db.StoredFiles.Add(entity);
        if (file.Kind == FileKinds.Cv) stub.CvFile = entity;
        else stub.AvatarFile = entity;

        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            return false;
        }
    }

    public async Task<bool> SetLanguageAsync(int id, string language, CancellationToken ct) =>
        await db.Users.Where(u => u.Id == id && u.DeletedAt == null).ExecuteUpdateAsync(setters => setters.SetProperty(u => u.Language, language), ct) > 0;

    public async Task<bool> SetPasswordAsync(string email, string passwordHash, DateTime changedAtUtc, CancellationToken ct) =>
        await db.Users.Where(u => u.Email == email && u.DeletedAt == null)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(u => u.PasswordHash, passwordHash)
                .SetProperty(u => u.PasswordChangedAt, (DateTime?)changedAtUtc), ct) > 0;

    public async Task<bool> UpgradePasswordHashAsync(int id, string currentHash, string newHash, CancellationToken ct) =>
        await db.Users.Where(u => u.Id == id && u.PasswordHash == currentHash)
            .ExecuteUpdateAsync(setters => setters.SetProperty(u => u.PasswordHash, newHash), ct) > 0;

    public Task<SuspendAdminOutcome> SuspendAdminAsync(int id, DateTime nowUtc, CancellationToken ct) =>
        // EnableRetryOnFailure means a hand-made transaction has to run inside the execution strategy.
        db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            // Serializable: the reads lock what they saw, so of two operators suspending the last two administrators one deadlocks, retries and is refused.
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
            var admins = db.Users.Where(u => u.Role == UserRole.Admin && u.DeletedAt == null);

            var status = await admins.Where(u => u.Id == id).Select(u => (UserStatus?)u.Status).FirstOrDefaultAsync(ct);
            if (status is null) return SuspendAdminOutcome.NotFound;
            if (status == UserStatus.Suspended) return SuspendAdminOutcome.AlreadySuspended;
            if (!await admins.AnyAsync(u => u.Id != id && u.Status == UserStatus.Active, ct)) return SuspendAdminOutcome.LastActiveAdmin;

            await db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(setters => setters.SetProperty(u => u.Status, UserStatus.Suspended), ct);
            await db.Sessions.Where(s => s.UserId == id && s.RevokedAt == null).ExecuteUpdateAsync(setters => setters.SetProperty(s => s.RevokedAt, (DateTime?)nowUtc), ct);
            await transaction.CommitAsync(ct);
            return SuspendAdminOutcome.Done;
        });

    // An expression (not a method) so EF selects just these columns instead of loading the whole row.
    private static readonly Expression<Func<UserEntity, User>> ToUser = u =>
        new User(u.Id, u.FullName, u.Email, u.PasswordHash, u.Role, u.Status,
            u.Employer == null ? u.Industry : u.Employer.Industry,
            u.Employer == null ? null : u.Employer.Name,
            u.AvatarFile != null ? AvatarUrl.Prefix + u.AvatarFile.StorageKey : null);

    private static StoredFileEntity ToEntity(NewStoredFile file, int? ownerUserId = null) => new()
    {
        OwnerUserId = ownerUserId,
        Kind = file.Kind,
        StorageKey = file.StorageKey,
        OriginalName = file.OriginalName,
        ContentType = file.ContentType,
        SizeBytes = file.SizeBytes,
        Sha256 = file.Sha256,
        CreatedAt = DateTime.UtcNow,
    };
}
