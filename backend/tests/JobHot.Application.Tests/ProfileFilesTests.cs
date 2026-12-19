using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Application.Files;
using JobHot.Application.Seeker;
using JobHot.Domain;

namespace JobHot.Application.Tests;

/// <summary>MIG-03 part 2: the profile update writes bytes to file storage and metadata to the repository, in that order, and cleans up after a failure.</summary>
public sealed class ProfileFilesTests
{
    private readonly MemoryStorage _storage = new();
    private readonly ProfileUsers _users = new();
    private readonly SeekerService _service;

    public ProfileFilesTests()
    {
        _service = new SeekerService(new SeekerServiceApplyTests.ActiveJobs(7), new SeekerServiceApplyTests.NoSavedJobs(), new SeekerServiceApplyTests.FakeApplications(), _users, new FileStore(_storage));
    }

    private static UpdateProfileCommand Command(string? avatar = null, string? cv = null, string? cvName = null, string? email = null) =>
        new("Nguyễn Văn A", email, null, null, null, null, null, null, null, null, null, avatar, cv, cvName);

    [Fact]
    public async Task A_valid_cv_and_avatar_are_stored_and_their_metadata_reaches_the_repository()
    {
        var result = await _service.UpdateProfileAsync(3, Command(Samples.DataUrl("image/png", Samples.Png), Samples.DataUrl("application/pdf", Samples.Pdf), "CV.pdf"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        var update = Assert.Single(_users.Updates);
        Assert.Equal("CV.pdf", update.CvFile!.OriginalName);
        Assert.Equal("application/pdf", update.CvFile.ContentType);
        Assert.Equal(Samples.Pdf, _storage.Files[update.CvFile.StorageKey]);
        Assert.Equal(Samples.Png, _storage.Files[update.AvatarFile!.StorageKey]);
        Assert.Equal(2, _storage.Files.Count);
    }

    [Fact]
    public async Task Without_files_nothing_is_written_and_the_update_leaves_the_files_alone()
    {
        var result = await _service.UpdateProfileAsync(3, Command(), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(0, _storage.Files.Count);
        Assert.Null(Assert.Single(_users.Updates).CvFile);
        Assert.Null(_users.Updates[0].AvatarFile);
    }

    [Fact]
    public async Task An_invalid_cv_fails_the_whole_request_and_writes_nothing()
    {
        var result = await _service.UpdateProfileAsync(3, Command(Samples.DataUrl("image/png", Samples.Png), Samples.DataUrl("application/pdf", Samples.Png), "x.pdf"), CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal("profile.cv_invalid", result.Error.Code);
        Assert.Equal(0, _storage.Files.Count);
        Assert.Empty(_users.Updates);
    }

    [Fact]
    public async Task An_unusable_avatar_is_ignored_and_the_cv_is_still_saved()
    {
        var result = await _service.UpdateProfileAsync(3, Command(Samples.DataUrl("image/png", Samples.Html), Samples.DataUrl("application/pdf", Samples.Pdf), "x.pdf"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Null(Assert.Single(_users.Updates).AvatarFile);
        Assert.Equal(1, _storage.Files.Count);
    }

    [Fact]
    public async Task An_email_conflict_writes_no_file()
    {
        _users.TakenEmails.Add("taken@x.vn");

        var result = await _service.UpdateProfileAsync(3, Command(cv: Samples.DataUrl("application/pdf", Samples.Pdf), email: "taken@x.vn"), CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal("profile.email_taken", result.Error.Code);
        Assert.Equal(0, _storage.Files.Count);
    }

    [Fact]
    public async Task When_the_user_does_not_exist_the_bytes_are_taken_back()
    {
        _users.UpdateResult = false;

        var result = await _service.UpdateProfileAsync(3, Command(cv: Samples.DataUrl("application/pdf", Samples.Pdf)), CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal(ErrorKind.NotFound, result.Error.Kind);
        Assert.Equal(0, _storage.Files.Count);
    }

    [Fact]
    public async Task When_the_database_write_throws_the_bytes_are_taken_back_and_the_error_is_not_hidden()
    {
        _users.ThrowOnUpdate = true;

        await Assert.ThrowsAsync<InvalidOperationException>(() => _service.UpdateProfileAsync(3, Command(cv: Samples.DataUrl("application/pdf", Samples.Pdf)), CancellationToken.None));

        Assert.Equal(0, _storage.Files.Count);
    }

    private sealed class ProfileUsers : IUserRepository
    {
        public List<SeekerProfileUpdate> Updates { get; } = [];

        public HashSet<string> TakenEmails { get; } = [];

        public bool UpdateResult { get; set; } = true;

        public bool ThrowOnUpdate { get; set; }

        public Task<bool> UpdateSeekerProfileAsync(int id, SeekerProfileUpdate update, CancellationToken ct)
        {
            if (ThrowOnUpdate) throw new InvalidOperationException("database down");
            Updates.Add(update);
            return Task.FromResult(UpdateResult);
        }

        public Task<SeekerProfile?> GetSeekerProfileAsync(int id, CancellationToken ct) =>
            Task.FromResult<SeekerProfile?>(new SeekerProfile(id, "Nguyễn Văn A", "a@x.vn", null, null, null, null, null, null, null, null, null, null, null, null));

        public Task<bool> EmailUsedByOtherAsync(string email, int exceptUserId, CancellationToken ct) => Task.FromResult(TakenEmails.Contains(email));

        public Task<User?> FindByEmailAsync(string email, CancellationToken ct) => throw new NotSupportedException();

        public Task<User?> FindByIdAsync(int id, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> EmailExistsAsync(string email, CancellationToken ct) => throw new NotSupportedException();

        public Task<int?> CreateAsync(NewUser user, CancellationToken ct) => throw new NotSupportedException();

        public Task<AccountState?> GetAccountStateAsync(int id, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> SetPasswordAsync(string email, string passwordHash, DateTime changedAtUtc, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> UpgradePasswordHashAsync(int id, string currentHash, string newHash, CancellationToken ct) => throw new NotSupportedException();
    }
}
