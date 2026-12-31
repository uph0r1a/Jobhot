using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Application.Files;
using JobHot.Domain;

namespace JobHot.Application.Tests;

/// <summary>MIG-03 part 2 / API-06: an upload writes bytes to file storage and metadata to the repository, in that order, and cleans up after a failure.</summary>
public sealed class ProfileFilesTests
{
    private readonly MemoryStorage _storage = new();
    private readonly ProfileUsers _users = new();
    private readonly AccountFileService _service;

    public ProfileFilesTests()
    {
        _service = new AccountFileService(_users, new FileStore(_storage));
    }

    [Fact]
    public async Task A_valid_cv_is_stored_and_its_metadata_reaches_the_repository()
    {
        var result = await _service.SetCvAsync(3, Samples.Pdf, "CV.pdf", CancellationToken.None);

        Assert.True(result.IsSuccess);
        var file = Assert.Single(_users.Attached);
        Assert.Equal(FileKinds.Cv, file.Kind);
        Assert.Equal("CV.pdf", file.OriginalName);
        Assert.Equal("application/pdf", file.ContentType);
        Assert.Equal(Samples.Pdf, _storage.Files[file.StorageKey]);
    }

    [Fact]
    public async Task A_valid_avatar_is_stored_as_an_avatar()
    {
        var result = await _service.SetAvatarAsync(3, Samples.Png, CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(FileKinds.Avatar, Assert.Single(_users.Attached).Kind);
        Assert.Single(_storage.Files);
    }

    [Fact]
    public async Task An_invalid_file_writes_nothing()
    {
        var cv = await _service.SetCvAsync(3, Samples.Png, "x.pdf", CancellationToken.None);
        var avatar = await _service.SetAvatarAsync(3, Samples.Html, CancellationToken.None);

        Assert.Equal("profile.cv_invalid", cv.Error.Code);
        Assert.Equal("profile.avatar_invalid", avatar.Error.Code);
        Assert.Empty(_storage.Files);
        Assert.Empty(_users.Attached);
    }

    [Fact]
    public async Task When_the_user_does_not_exist_the_bytes_are_taken_back()
    {
        _users.AttachResult = false;

        var result = await _service.SetCvAsync(3, Samples.Pdf, "x.pdf", CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal(ErrorKind.NotFound, result.Error.Kind);
        Assert.Empty(_storage.Files);
    }

    [Fact]
    public async Task When_the_database_write_throws_the_bytes_are_taken_back_and_the_error_is_not_hidden()
    {
        _users.ThrowOnAttach = true;

        await Assert.ThrowsAsync<InvalidOperationException>(() => _service.SetCvAsync(3, Samples.Pdf, "x.pdf", CancellationToken.None));

        Assert.Empty(_storage.Files);
    }

    private sealed class ProfileUsers : IUserRepository
    {
    public Task<bool> SetLanguageAsync(int id, string language, CancellationToken ct) => Task.FromResult(id > 0);
        public List<NewStoredFile> Attached { get; } = [];

        public bool AttachResult { get; set; } = true;

        public bool ThrowOnAttach { get; set; }

        public Task<bool> AttachFileAsync(int userId, NewStoredFile file, CancellationToken ct)
        {
            if (ThrowOnAttach) throw new InvalidOperationException("database down");
            Attached.Add(file);
            return Task.FromResult(AttachResult);
        }

        public Task<bool> UpdateSeekerProfileAsync(int id, SeekerProfileUpdate update, CancellationToken ct) => throw new NotSupportedException();

        public Task<SeekerProfile?> GetSeekerProfileAsync(int id, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> EmailUsedByOtherAsync(string email, int exceptUserId, CancellationToken ct) => throw new NotSupportedException();

        public Task<User?> FindByEmailAsync(string email, CancellationToken ct) => throw new NotSupportedException();

        public Task<User?> FindByIdAsync(int id, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> EmailExistsAsync(string email, CancellationToken ct) => throw new NotSupportedException();

        public Task<int?> CreateAsync(NewUser user, CancellationToken ct) => throw new NotSupportedException();

        public Task<AccountState?> GetAccountStateAsync(int id, CancellationToken ct) => throw new NotSupportedException();

        public Task<SuspendAdminOutcome> SuspendAdminAsync(int id, DateTime nowUtc, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> SetPasswordAsync(string email, string passwordHash, DateTime changedAtUtc, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> UpgradePasswordHashAsync(int id, string currentHash, string newHash, CancellationToken ct) => throw new NotSupportedException();
    }
}
