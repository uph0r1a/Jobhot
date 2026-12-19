using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Application.Files;
using JobHot.Domain;

namespace JobHot.Application.Tests;

/// <summary>NEW-09: a verified login rewrites an old-format hash; nothing about that may fail or change the login.</summary>
public sealed class AuthServiceHashUpgradeTests
{
    private readonly FakeUsers _users = new();
    private readonly AuthService _service;

    public AuthServiceHashUpgradeTests()
    {
        var passwords = new FakePasswords();
        _users.Users.Add(new User(1, "Cũ", "old@example.com", "old:Matkhau#1", UserRole.User, UserStatus.Active, null, null, null));
        _users.Users.Add(new User(2, "Mới", "new@example.com", "hash:Matkhau#2", UserRole.User, UserStatus.Active, null, null, null));
        _users.Users.Add(new User(3, "Khóa", "locked@example.com", "old:Matkhau#3", UserRole.User, UserStatus.Suspended, null, null, null));
        _service = new AuthService(_users, passwords, new PasswordTimingDecoy(passwords), new FakeEmail(), new FileStore(new MemoryStorage()));
    }

    [Fact]
    public async Task A_correct_login_with_an_old_hash_rewrites_it_and_still_succeeds()
    {
        var result = await _service.LoginAsync("old@example.com", "Matkhau#1", CancellationToken.None);

        Assert.True(result.IsSuccess);
        var upgrade = Assert.Single(_users.HashUpgrades);
        Assert.Equal((1, "old:Matkhau#1", "hash:Matkhau#1"), upgrade);
    }

    [Fact]
    public async Task The_upgrade_does_not_touch_password_changed_at_so_no_session_ends()
    {
        await _service.LoginAsync("old@example.com", "Matkhau#1", CancellationToken.None);

        Assert.Empty(_users.PasswordChangedAt);
        Assert.Empty(_users.PasswordUpdates);
    }

    [Fact]
    public async Task The_next_login_uses_the_new_hash_and_does_not_rewrite_again()
    {
        await _service.LoginAsync("old@example.com", "Matkhau#1", CancellationToken.None);
        var again = await _service.LoginAsync("old@example.com", "Matkhau#1", CancellationToken.None);

        Assert.True(again.IsSuccess);
        Assert.Single(_users.HashUpgrades);
    }

    [Fact]
    public async Task A_current_hash_is_left_alone()
    {
        var result = await _service.LoginAsync("new@example.com", "Matkhau#2", CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Empty(_users.HashUpgrades);
    }

    [Fact]
    public async Task A_wrong_password_never_rewrites_anything()
    {
        var result = await _service.LoginAsync("old@example.com", "sai-mat-khau", CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Empty(_users.HashUpgrades);
        Assert.Equal("old:Matkhau#1", _users.Users[0].PasswordHash);
    }

    [Fact]
    public async Task A_suspended_account_is_refused_and_its_hash_is_not_rewritten()
    {
        var result = await _service.LoginAsync("locked@example.com", "Matkhau#3", CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Empty(_users.HashUpgrades);
    }

    [Fact]
    public async Task A_failing_database_write_does_not_fail_the_login()
    {
        _users.FailUpgrade = true;

        var result = await _service.LoginAsync("old@example.com", "Matkhau#1", CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("old:Matkhau#1", _users.Users[0].PasswordHash);
    }

    [Fact]
    public async Task A_password_changed_in_the_meantime_is_not_overwritten()
    {
        // the stored hash is no longer the one that verified (a reset happened between the read and the write)
        var swapped = await _users.UpgradePasswordHashAsync(1, "old:something-else", "hash:x", CancellationToken.None);

        Assert.False(swapped);
        Assert.Equal("old:Matkhau#1", _users.Users[0].PasswordHash);
    }
}
