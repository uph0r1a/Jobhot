using System.Security.Cryptography;
using JobHot.Application.Abstractions;
using JobHot.Application.Files;
using JobHot.Domain;
using JobHot.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;

namespace JobHot.Infrastructure.Tests;

/// <summary>
/// MIG-03 acceptance on a real MariaDB, in process: <see cref="DependencyInjection.AddInfrastructure"/> builds a provider that validates (scopes and
/// every registration resolves), and the file-metadata queries (<c>stored_files</c>, the user and application links) run on real EF Core and the
/// schema from <c>scripts/reset-db.sh</c>. Needs <c>JOBHOT_TEST_DB</c> and returns early without it, like <see cref="MessageTests"/>. The writes in the
/// second test are rolled back. The end-to-end half (real API, uploads, every list endpoint) is <c>JobHot.Api.IntegrationTests.FileMetadataAndStorageTests</c>.
/// </summary>
public sealed class FileMetadataAndDependencyInjectionTests
{
    private sealed class TestEnvironment(string root) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Production;
        public string ApplicationName { get; set; } = "JobHot.Infrastructure.Tests";
        public string ContentRootPath { get; set; } = root;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private static ServiceProvider BuildProvider(string connection, string storagePath)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ConnectionStrings:JobHot"] = connection,
            ["Storage:Path"] = storagePath,
            ["Security:HashKey"] = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)),
        }).Build();

        var services = new ServiceCollection();
        services.AddLogging();
        services.AddInfrastructure(configuration, new TestEnvironment(storagePath)); // Production rules: nothing is defaulted
        return services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true, ValidateOnBuild = true });
    }

    private static string? Connection() => Environment.GetEnvironmentVariable("JOBHOT_TEST_DB") is { Length: > 0 } c && !string.IsNullOrWhiteSpace(c) ? c : null;

    [Fact]
    public async Task The_infrastructure_registrations_resolve_and_every_repository_answers_on_real_EF_Core()
    {
        if (Connection() is not { } connection) return;
        var scratch = Directory.CreateTempSubdirectory("jobhot-mig03-di-").FullName;
        try
        {
            await using var provider = BuildProvider(connection, scratch); // ValidateOnBuild throws for a registration that cannot be built
            await using var scope = provider.CreateAsyncScope();
            var sp = scope.ServiceProvider;
            var ct = CancellationToken.None;

            Assert.NotNull(sp.GetRequiredService<IFileStorage>());
            var catalog = sp.GetRequiredService<IFileCatalog>();
            Assert.Null(await catalog.FindAvatarAsync(new string('0', 32), ct));

            // Queries over the tables the seed fills, one per repository: they only have to run (mapping, translation, collation) and return sane shapes.
            Assert.NotNull(await sp.GetRequiredService<IUserRepository>().FindByIdAsync(1, ct));
            Assert.NotEmpty(await sp.GetRequiredService<ICategoryRepository>().ListWithActiveCountsAsync(ct));
            Assert.NotNull(await sp.GetRequiredService<IJobRepository>().FindActiveAsync(5, ct));
            Assert.NotNull(await sp.GetRequiredService<IUserRepository>().GetSeekerProfileAsync(6, ct));
            Assert.NotNull(await sp.GetRequiredService<ISavedJobRepository>().ListAsync(6, ct));
            Assert.NotNull(await sp.GetRequiredService<IApplicationRepository>().ListForUserAsync(6, ct));
            Assert.NotNull(await sp.GetRequiredService<IMessageRepository>().ListAsync(6, ct));
            Assert.NotNull(await sp.GetRequiredService<IEmployerRepository>().ListApplicantsAsync(4, null, null, 1, 20, ct));
        }
        finally
        {
            try { Directory.Delete(scratch, recursive: true); } catch (IOException) { }
        }
    }

    [Fact]
    public async Task File_metadata_round_trips_through_the_user_and_catalog_and_the_constraints_hold()
    {
        if (Connection() is not { } connection) return;
        var options = new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(connection, ServerVersion.AutoDetect(connection)).Options;
        await using var db = new JobHotDbContext(options);
        await using var tx = await db.Database.BeginTransactionAsync();
        var ct = CancellationToken.None;
        var users = new EfUserRepository(db);
        var catalog = new EfFileCatalog(db);

        static string Key() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
        static NewStoredFile NewFile(string kind, string key, string name, string type) => new(kind, key, name, type, 123, new string('a', 64));
        var avatarKey = Key();
        var cvKey = Key();

        // The profile update inserts both metadata rows and links them to the seeker (user 6) in one SaveChanges.
        var update = new SeekerProfileUpdate("MIG-03 test", null, null, null, null, null, null, null, null, null, null,
            NewFile(FileKinds.Avatar, avatarKey, "avatar.png", "image/png"), NewFile(FileKinds.Cv, cvKey, "Hồ sơ 📄.pdf", "application/pdf"));
        Assert.True(await users.UpdateSeekerProfileAsync(6, update, ct));
        db.ChangeTracker.Clear();

        var info = await catalog.FindAvatarAsync(avatarKey, ct);
        Assert.NotNull(info);
        Assert.Equal("image/png", info.ContentType);
        Assert.Equal(avatarKey, info.StorageKey);
        Assert.Null(await catalog.FindAvatarAsync(cvKey, ct)); // a CV is never served as an avatar
        Assert.Equal(AvatarUrl.For(avatarKey), (await users.FindByIdAsync(6, ct))!.Avatar);

        var cv = await db.StoredFiles.AsNoTracking().SingleAsync(f => f.StorageKey == cvKey, ct);
        Assert.Equal(6, cv.OwnerUserId);
        Assert.Equal("Hồ sơ 📄.pdf", cv.OriginalName); // utf8mb4 round trip
        Assert.Equal(cv.Id, await db.Users.Where(u => u.Id == 6).Select(u => u.CvFileId).SingleAsync(ct));

        // A soft-deleted avatar is gone for the catalog.
        await db.StoredFiles.Where(f => f.StorageKey == avatarKey).ExecuteUpdateAsync(s => s.SetProperty(f => f.DeletedAt, (DateTime?)DateTime.UtcNow), ct);
        Assert.Null(await catalog.FindAvatarAsync(avatarKey, ct));

        // Removing the CV row clears the user's link (ON DELETE SET NULL) instead of failing or deleting the user.
        await db.StoredFiles.Where(f => f.Id == cv.Id).ExecuteDeleteAsync(ct);
        Assert.Null(await db.Users.Where(u => u.Id == 6).Select(u => u.CvFileId).SingleAsync(ct));

        // The table refuses a duplicate storage key and a kind outside the CHECK list.
        db.StoredFiles.Add(new StoredFileEntity { Kind = FileKinds.Cv, StorageKey = Key(), OriginalName = "a.pdf", ContentType = "application/pdf", SizeBytes = 1, Sha256 = new string('b', 64), CreatedAt = DateTime.UtcNow });
        await db.SaveChangesAsync(ct);
        db.ChangeTracker.Clear();

        db.StoredFiles.Add(new StoredFileEntity { Kind = "avatar", StorageKey = avatarKey, OriginalName = "b.png", ContentType = "image/png", SizeBytes = 1, Sha256 = new string('c', 64), CreatedAt = DateTime.UtcNow });
        await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(ct));
        db.ChangeTracker.Clear();

        db.StoredFiles.Add(new StoredFileEntity { Kind = "video", StorageKey = Key(), OriginalName = "c.mp4", ContentType = "video/mp4", SizeBytes = 1, Sha256 = new string('d', 64), CreatedAt = DateTime.UtcNow });
        await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(ct));

        await tx.RollbackAsync(ct);
    }
}
