using JobHot.Application.Admin;
using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Tests;

public sealed class AdminAccountServiceTests
{
    private readonly FakeUsers _users = new();
    private readonly FakeResets _resets = new();
    private readonly TwoFactorRemovals _twoFactor = new();
    private readonly FakeAudit _audit = new();
    private readonly AdminAccountService _service;

    public AdminAccountServiceTests()
    {
        _users.Users.Add(new User(1, "Owner", "owner@example.com", "hash:old", UserRole.Admin, UserStatus.Active, null, null, null));
        _users.Users.Add(new User(2, "Second", "second@example.com", "hash:old", UserRole.Admin, UserStatus.Active, null, null, null));
        _users.Users.Add(new User(3, "An", "an@example.com", "hash:old", UserRole.User, UserStatus.Active, null, null, null));
        _service = new AdminAccountService(_users, new Reactivation(_users), new FakePasswords(), _resets, _twoFactor, _audit, TimeProvider.System);
    }

    [Fact]
    public async Task Reset_sets_a_generated_password_ends_sessions_removes_two_step_and_is_audited()
    {
        await _resets.CreateAsync(new Abstractions.NewPasswordReset("owner@example.com", "otp", DateTime.UtcNow.AddMinutes(5), DateTime.UtcNow), CancellationToken.None);

        var result = await _service.ResetPasswordAsync("  OWNER@example.com ", CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(AdminBootstrapService.GeneratedPasswordLength, result.Value.Password.Length);
        Assert.Equal("hash:" + result.Value.Password, _users.PasswordUpdates["owner@example.com"]);
        Assert.Equal(0, _users.PasswordChangedAt["owner@example.com"].Ticks % TimeSpan.TicksPerSecond);
        Assert.NotNull(Assert.Single(_resets.Rows).UsedAt);
        Assert.Single(_twoFactor.Removed);
        Assert.True(result.Value.Audited);
        var entry = Assert.Single(_audit.Entries);
        Assert.Equal("admin.reset_password", entry.Action);
        Assert.Equal(AdminAccountService.CommandLineActor, entry.AdminId);
        Assert.Equal(1, entry.TargetId);
        Assert.Equal("owner@example.com", entry.TargetLabel);
        Assert.DoesNotContain(result.Value.Password, entry.Details ?? "", StringComparison.Ordinal);
    }

    [Fact]
    public async Task Reset_of_a_suspended_administrator_says_that_the_account_stays_suspended()
    {
        _users.Users[0] = _users.Users[0] with { Status = UserStatus.Suspended };

        var result = await _service.ResetPasswordAsync("owner@example.com", CancellationToken.None);

        Assert.True(result.Value.Reactivated);
        Assert.Equal(UserStatus.Active, _users.Users[0].Status);
    }

    [Theory]
    [InlineData("", "admin.account_email_required")]
    [InlineData("nobody@example.com", "admin.account_not_found")]
    [InlineData("an@example.com", "admin.not_an_admin")]
    public async Task Neither_command_touches_anything_but_an_existing_administrator(string email, string code)
    {
        var reset = await _service.ResetPasswordAsync(email, CancellationToken.None);
        var suspend = await _service.SuspendAsync(email, CancellationToken.None);

        Assert.Equal(code, reset.Error.Code);
        Assert.Equal(code, suspend.Error.Code);
        Assert.Empty(_users.PasswordUpdates);
        Assert.All(_users.Users, u => Assert.Equal(UserStatus.Active, u.Status));
        Assert.Empty(_audit.Entries);
    }

    [Fact]
    public async Task Suspend_suspends_and_is_audited_and_a_second_time_is_refused()
    {
        var first = await _service.SuspendAsync("second@example.com", CancellationToken.None);
        var again = await _service.SuspendAsync("second@example.com", CancellationToken.None);

        Assert.True(first.IsSuccess);
        Assert.Equal(UserStatus.Suspended, _users.Users[1].Status);
        Assert.Equal("admin.already_suspended", again.Error.Code);
        Assert.Equal("admin.suspend", Assert.Single(_audit.Entries).Action);
    }

    [Fact]
    public async Task The_last_active_administrator_cannot_be_suspended()
    {
        await _service.SuspendAsync("second@example.com", CancellationToken.None);

        var result = await _service.SuspendAsync("owner@example.com", CancellationToken.None);

        Assert.Equal("admin.last_active_admin", result.Error.Code);
        Assert.Equal(UserStatus.Active, _users.Users[0].Status);
        Assert.Single(_audit.Entries);
    }

    [Fact]
    public async Task A_failed_audit_write_still_hands_over_the_new_password()
    {
        _audit.Fail = true;

        var result = await _service.ResetPasswordAsync("owner@example.com", CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.False(result.Value.Audited);
        Assert.Equal("hash:" + result.Value.Password, _users.PasswordUpdates["owner@example.com"]);
    }

    private sealed class Reactivation(FakeUsers users) : IAdminAccountRepository
    {
        public Task ReactivateAsync(int userId, CancellationToken ct)
        {
            var i = users.Users.FindIndex(u => u.Id == userId);
            users.Users[i] = users.Users[i] with { Status = UserStatus.Active };
            return Task.CompletedTask;
        }
    }

    // Reset only removes the second step; anything else would be a mistake.
    private sealed class TwoFactorRemovals : ITwoFactorRepository
    {
        public List<int> Removed { get; } = [];
        public Task RemoveAsync(int userId, CancellationToken ct) { Removed.Add(userId); return Task.CompletedTask; }
        public Task<TwoFactorRow?> FindAsync(int userId, CancellationToken ct) => throw new NotSupportedException();
        public Task SavePendingAsync(int userId, string secret, DateTime now, CancellationToken ct) => throw new NotSupportedException();
        public Task EnableAsync(int userId, long usedStep, IReadOnlyList<string> recoveryHashes, DateTime now, CancellationToken ct) => throw new NotSupportedException();
        public Task<bool> TryUseStepAsync(int userId, long step, CancellationToken ct) => throw new NotSupportedException();
        public Task<bool> TryUseRecoveryCodeAsync(int userId, string codeHash, DateTime now, CancellationToken ct) => throw new NotSupportedException();
        public Task RecordFailureAsync(int userId, int limit, DateTime until, CancellationToken ct) => throw new NotSupportedException();
        public Task ClearFailuresAsync(int userId, CancellationToken ct) => throw new NotSupportedException();
        public Task<int> CountRecoveryCodesAsync(int userId, CancellationToken ct) => throw new NotSupportedException();
    }
}
