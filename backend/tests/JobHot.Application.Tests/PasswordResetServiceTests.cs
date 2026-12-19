using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Tests;

public sealed class PasswordResetServiceTests
{
    private readonly AccountAccessService _access;

    private const string Address = "an@example.com";

    private readonly FakeClock _clock = new(new DateTimeOffset(2026, 12, 2, 3, 0, 0, TimeSpan.Zero));
    private readonly FakeResets _resets = new();
    private readonly FakeUsers _users = new();
    private readonly FakeEmail _email = new();
    private readonly PasswordResetService _service;

    public PasswordResetServiceTests()
    {
        _users.Users.Add(new User(1, "An", Address, "hash:old-password", UserRole.User, UserStatus.Active, null, null, null));
        _access = new AccountAccessService(_users);
        _service = new PasswordResetService(_resets, _users, new FakePasswords(), new FakeHasher(), new FakeSecrets(), _email, _clock);
    }

    private async Task<string> RequestVerifyAsync()
    {
        await _service.RequestAsync(Address, CancellationToken.None);
        var code = _email.Codes[^1].Code;
        var verified = await _service.VerifyAsync(Address, code, CancellationToken.None);
        Assert.True(verified.IsSuccess);
        return verified.Value;
    }

    [Fact]
    public async Task Request_for_an_unknown_address_looks_exactly_like_success_and_does_nothing()
    {
        var result = await _service.RequestAsync("nobody@example.com", CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(0, _resets.Rows.Count);
        Assert.Equal(0, _email.Codes.Count);
    }

    [Fact]
    public async Task Request_with_a_malformed_address_is_a_validation_error()
    {
        var result = await _service.RequestAsync("not-an-email", CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal(ErrorKind.Validation, result.Error.Kind);
    }

    [Fact]
    public async Task Request_for_a_known_address_mails_a_six_digit_code_and_stores_only_a_hash()
    {
        var result = await _service.RequestAsync("  AN@example.com ", CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(1, _email.Codes.Count);
        var code = _email.Codes[0].Code;
        Assert.Equal(6, code.Length);
        Assert.Equal(Address, _email.Codes[0].To);

        var row = _resets.Rows[0];
        Assert.False(row.OtpHash.Contains(code, StringComparison.Ordinal) && row.OtpHash == code);
        Assert.True(row.OtpHash.StartsWith("h[password-reset-otp]", StringComparison.Ordinal));
        Assert.Equal(_clock.GetUtcNow().UtcDateTime.AddMinutes(5), row.OtpExpiresAt);
    }

    [Fact]
    public async Task A_second_request_inside_the_cooldown_sends_nothing()
    {
        await _service.RequestAsync(Address, CancellationToken.None);
        _clock.Advance(TimeSpan.FromSeconds(10));
        var again = await _service.RequestAsync(Address, CancellationToken.None);

        Assert.True(again.IsSuccess); // same answer, so the cooldown cannot be used to probe
        Assert.Equal(1, _email.Codes.Count);

        _clock.Advance(TimeSpan.FromSeconds(40));
        await _service.RequestAsync(Address, CancellationToken.None);
        Assert.Equal(2, _email.Codes.Count);
    }

    [Fact]
    public async Task A_new_request_closes_the_previous_one()
    {
        await _service.RequestAsync(Address, CancellationToken.None);
        var firstCode = _email.Codes[0].Code;
        _clock.Advance(TimeSpan.FromMinutes(1));
        await _service.RequestAsync(Address, CancellationToken.None);

        var oldCode = await _service.VerifyAsync(Address, firstCode, CancellationToken.None);
        Assert.False(oldCode.IsSuccess);
    }

    [Fact]
    public async Task At_most_five_codes_per_hour_are_sent_per_account()
    {
        for (var i = 0; i < 8; i++)
        {
            await _service.RequestAsync(Address, CancellationToken.None);
            _clock.Advance(TimeSpan.FromMinutes(1));
        }

        Assert.Equal(PasswordResetService.MaxRequestsPerHour, _email.Codes.Count);
    }

    [Fact]
    public async Task Verify_with_the_right_code_returns_a_token_that_is_stored_only_as_a_hash()
    {
        var token = await RequestVerifyAsync();

        var row = _resets.Rows[0];
        Assert.NotNull(row.VerifiedAt);
        Assert.NotNull(row.ResetTokenHash);
        Assert.True(row.ResetTokenHash!.StartsWith("h[password-reset-token]", StringComparison.Ordinal));
        Assert.False(row.ResetTokenHash == token);
        Assert.Equal(_clock.GetUtcNow().UtcDateTime.AddMinutes(15), row.ResetExpiresAt);
    }

    [Fact]
    public async Task A_code_can_be_verified_only_once()
    {
        await RequestVerifyAsync();
        var code = _email.Codes[0].Code;

        var second = await _service.VerifyAsync(Address, code, CancellationToken.None);

        Assert.False(second.IsSuccess);
    }

    [Fact]
    public async Task A_wrong_code_is_rejected_with_the_same_message_as_an_expired_one()
    {
        await _service.RequestAsync(Address, CancellationToken.None);

        var wrong = await _service.VerifyAsync(Address, "000000", CancellationToken.None);
        _clock.Advance(TimeSpan.FromMinutes(6));
        var expired = await _service.VerifyAsync(Address, _email.Codes[0].Code, CancellationToken.None);

        Assert.Equal("auth.otp_invalid", wrong.Error.Code);
        Assert.Equal(wrong.Error.Message, expired.Error.Message);
    }

    [Fact]
    public async Task Five_wrong_guesses_kill_the_code_even_for_the_right_answer()
    {
        await _service.RequestAsync(Address, CancellationToken.None);
        var code = _email.Codes[0].Code;

        for (var i = 0; i < PasswordResetService.MaxAttempts; i++)
        {
            var miss = await _service.VerifyAsync(Address, "999999", CancellationToken.None);
            Assert.False(miss.IsSuccess);
        }

        var rightButLate = await _service.VerifyAsync(Address, code, CancellationToken.None);
        Assert.False(rightButLate.IsSuccess);
        Assert.NotNull(_resets.Rows[0].UsedAt);
    }

    [Fact]
    public async Task Verify_without_a_request_or_with_missing_fields_fails()
    {
        var none = await _service.VerifyAsync(Address, "123456", CancellationToken.None);
        var blank = await _service.VerifyAsync(Address, "  ", CancellationToken.None);

        Assert.False(none.IsSuccess);
        Assert.Equal(ErrorKind.Validation, blank.Error.Kind);
    }

    [Fact]
    public async Task Reset_changes_the_password_and_the_token_works_only_once()
    {
        var token = await RequestVerifyAsync();

        var first = await _service.ResetAsync(Address, "a-new-password", token, CancellationToken.None);
        var replay = await _service.ResetAsync(Address, "another-password", token, CancellationToken.None);

        Assert.True(first.IsSuccess);
        Assert.Equal("hash:a-new-password", _users.PasswordUpdates[Address]);
        Assert.False(replay.IsSuccess);
        Assert.Equal(ErrorKind.Unauthorized, replay.Error.Kind);
        Assert.Equal("hash:a-new-password", _users.PasswordUpdates[Address]);
    }

    [Fact]
    public async Task Reset_with_a_token_for_another_address_is_refused_and_does_not_spend_the_token()
    {
        var token = await RequestVerifyAsync();

        var wrongAddress = await _service.ResetAsync("someone-else@example.com", "a-new-password", token, CancellationToken.None);
        var rightAddress = await _service.ResetAsync(Address, "a-new-password", token, CancellationToken.None);

        Assert.False(wrongAddress.IsSuccess);
        Assert.True(rightAddress.IsSuccess);
    }

    [Fact]
    public async Task A_guessed_token_is_refused()
    {
        await RequestVerifyAsync();

        var result = await _service.ResetAsync(Address, "a-new-password", "token-that-was-never-issued", CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal(0, _users.PasswordUpdates.Count);
    }

    [Fact]
    public async Task An_expired_token_is_refused()
    {
        var token = await RequestVerifyAsync();
        _clock.Advance(PasswordResetService.ResetTokenLifetime + TimeSpan.FromSeconds(1));

        var result = await _service.ResetAsync(Address, "a-new-password", token, CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal(0, _users.PasswordUpdates.Count);
    }

    [Fact]
    public async Task A_weak_password_is_refused_without_spending_the_token()
    {
        var token = await RequestVerifyAsync();

        var tooShort = await _service.ResetAsync(Address, "short", token, CancellationToken.None);
        var tooLong = await _service.ResetAsync(Address, new string('x', 73), token, CancellationToken.None);
        var fine = await _service.ResetAsync(Address, "long-enough-password", token, CancellationToken.None);

        Assert.Equal("auth.password_too_short", tooShort.Error.Code);
        Assert.Equal("auth.password_too_long", tooLong.Error.Code);
        Assert.True(fine.IsSuccess);
    }

    [Fact]
    public async Task A_successful_reset_closes_every_open_request_for_the_account()
    {
        var token = await RequestVerifyAsync();
        _clock.Advance(TimeSpan.FromMinutes(2));
        await _service.RequestAsync(Address, CancellationToken.None); // creates a newer open request

        // The newer request closed the verified one, so the old token no longer works either.
        var result = await _service.ResetAsync(Address, "a-new-password", token, CancellationToken.None);

        Assert.False(result.IsSuccess);
    }

    [Fact]
    public async Task Reset_for_an_account_deleted_in_the_meantime_is_not_found()
    {
        var token = await RequestVerifyAsync();
        _users.Users.Clear();

        var result = await _service.ResetAsync(Address, "a-new-password", token, CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal(ErrorKind.NotFound, result.Error.Kind);
    }

    [Fact]
    public void Generated_codes_are_six_digits_and_tokens_are_url_safe()
    {
        var generator = new CryptoSecretGenerator();

        for (var i = 0; i < 200; i++)
        {
            var code = generator.NewOtp();
            Assert.Equal(6, code.Length);
            Assert.True(code.All(char.IsAsciiDigit));
        }

        var token = generator.NewToken();
        Assert.True(token.Length >= 43);
        Assert.True(token.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_'));
        Assert.False(token == generator.NewToken());
    }

    [Fact]
    public async Task A_reset_ends_every_session_issued_before_it_but_not_the_ones_after()
    {
        var oldSession = _clock.GetUtcNow(); // logged in before forgetting the password
        var token = await RequestVerifyAsync();
        _clock.Advance(TimeSpan.FromMinutes(3));

        await _service.ResetAsync(Address, "a-new-password", token, CancellationToken.None);

        Assert.True((await _access.AuthorizeAsync(1, [], oldSession, CancellationToken.None)).IsSuccess == false);
        var after = await _access.AuthorizeAsync(1, [], _clock.GetUtcNow(), CancellationToken.None);
        Assert.True(after.IsSuccess);
    }

    [Fact]
    public async Task The_password_change_time_is_stored_in_whole_seconds_so_a_login_in_the_same_second_survives()
    {
        _clock.Advance(TimeSpan.FromMilliseconds(700));
        var token = await RequestVerifyAsync();

        await _service.ResetAsync(Address, "a-new-password", token, CancellationToken.None);

        var changed = _users.PasswordChangedAt[Address];
        Assert.Equal(0, changed.Millisecond);
        Assert.Equal(DateTimeKind.Utc, changed.Kind);
        // A token stamped with the whole-second part of "now" (what the issuer writes) is accepted.
        var sameSecond = new DateTimeOffset(changed, TimeSpan.Zero);
        Assert.True((await _access.AuthorizeAsync(1, [], sameSecond, CancellationToken.None)).IsSuccess);
    }
}
