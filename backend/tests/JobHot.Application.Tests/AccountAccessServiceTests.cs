using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Tests;

public sealed class AccountAccessServiceTests
{
    private static readonly DateTime ChangedAt = new(2026, 12, 3, 10, 0, 0, DateTimeKind.Utc);

    private readonly FakeUsers _users = new();
    private readonly AccountAccessService _service;

    public AccountAccessServiceTests()
    {
        _users.Users.Add(new User(1, "An", "an@example.com", "hash", UserRole.User, UserStatus.Active, null, null, null));
        _users.Users.Add(new User(2, "Bình", "binh@example.com", "hash", UserRole.Employer, UserStatus.Suspended, null, null, null));
        _service = new AccountAccessService(_users);
    }

    [Fact]
    public async Task An_account_whose_password_never_changed_accepts_any_token_even_one_without_an_issue_time()
    {
        Assert.True((await _service.AuthorizeAsync(1, [], null, CancellationToken.None)).IsSuccess);
        Assert.True((await _service.AuthorizeAsync(1, [UserRole.User], DateTimeOffset.UnixEpoch, CancellationToken.None)).IsSuccess);
    }

    [Fact]
    public async Task A_token_issued_before_the_password_change_is_refused_with_a_clear_code()
    {
        _users.PasswordChangedAt["an@example.com"] = ChangedAt;

        var result = await _service.AuthorizeAsync(1, [], new DateTimeOffset(ChangedAt.AddSeconds(-1), TimeSpan.Zero), CancellationToken.None);

        Assert.Equal(ErrorKind.Unauthorized, result.Error.Kind);
        Assert.Equal("auth.session_revoked", result.Error.Code);
    }

    [Fact]
    public async Task A_token_issued_at_or_after_the_change_is_accepted()
    {
        _users.PasswordChangedAt["an@example.com"] = ChangedAt;

        Assert.True((await _service.AuthorizeAsync(1, [], new DateTimeOffset(ChangedAt, TimeSpan.Zero), CancellationToken.None)).IsSuccess);
        Assert.True((await _service.AuthorizeAsync(1, [], new DateTimeOffset(ChangedAt.AddHours(2), TimeSpan.Zero), CancellationToken.None)).IsSuccess);
    }

    [Fact]
    public async Task A_token_without_an_issue_time_is_refused_once_the_password_has_changed()
    {
        _users.PasswordChangedAt["an@example.com"] = ChangedAt;

        var result = await _service.AuthorizeAsync(1, [], null, CancellationToken.None);

        Assert.Equal("auth.session_revoked", result.Error.Code);
    }

    [Fact]
    public async Task Unknown_suspended_and_wrong_role_accounts_are_still_refused()
    {
        Assert.Equal("auth.session_invalid", (await _service.AuthorizeAsync(99, [], null, CancellationToken.None)).Error.Code);
        Assert.Equal("auth.suspended", (await _service.AuthorizeAsync(2, [], null, CancellationToken.None)).Error.Code);
        Assert.Equal("auth.forbidden", (await _service.AuthorizeAsync(1, [UserRole.Admin], null, CancellationToken.None)).Error.Code);
    }
}
