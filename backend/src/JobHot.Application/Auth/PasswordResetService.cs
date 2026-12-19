using System.Security.Cryptography;
using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Auth;

/// <summary>
/// "Forgot password": e-mail → 6-digit code → single-use reset token → new password. Rules (ADR 0005), each one closing a
/// finding the PHP version had: codes and tokens are stored only as keyed hashes (SEC-15); the code dies after 5 wrong
/// guesses (SEC-06); the reset token is random, bound to the e-mail, short-lived and spendable once (SEC-02, NEW-12);
/// the answer to "forgot" is identical for unknown and known e-mails and the mail is sent in the background (NEW-11);
/// a new password closes every other open request for that account and ends every session issued before it (SEC-16).
/// </summary>
public sealed class PasswordResetService(
    IPasswordResetRepository resets,
    IUserRepository users,
    IPasswordService passwords,
    IHasher hasher,
    ISecretGenerator secrets,
    IEmailSender email,
    TimeProvider clock)
{
    public static readonly TimeSpan OtpLifetime = TimeSpan.FromMinutes(5);
    public static readonly TimeSpan ResetTokenLifetime = TimeSpan.FromMinutes(15);

    /// <summary>The front end lets people ask for a new code after 60 s; 45 s leaves room for clock and network jitter.</summary>
    public static readonly TimeSpan Cooldown = TimeSpan.FromSeconds(45);

    public const int MaxAttempts = 5;
    public const int MaxRequestsPerHour = 5;

    public const string GenericRequestedMessage = "Nếu email tồn tại, mã OTP đã được gửi.";

    private const string OtpPurpose = "password-reset-otp";
    private const string TokenPurpose = "password-reset-token";

    private static readonly Error OtpInvalid = new(ErrorKind.Validation, "auth.otp_invalid", "Mã OTP không đúng hoặc đã hết hạn.");
    private static readonly Error TokenInvalid = new(ErrorKind.Unauthorized, "auth.reset_token_invalid", "Mã xác minh không hợp lệ hoặc đã hết hạn.");

    /// <summary>Always succeeds for a well-formed e-mail, whether or not an account exists.</summary>
    public async Task<Result<Unit>> RequestAsync(string? emailInput, CancellationToken ct)
    {
        var address = Input.Clean(emailInput);
        if (!Input.IsValidEmail(address)) return new Error(ErrorKind.Validation, "auth.invalid_email", "Email không hợp lệ.");

        var now = clock.GetUtcNow().UtcDateTime;
        var user = await users.FindByEmailAsync(address, ct);
        if (user is null) return Result<Unit>.Success(default);

        // Throttle per account as well as per IP: nobody can use this form to flood somebody else's mailbox.
        var latest = await resets.FindLatestAsync(user.Email, ct);
        if (latest is not null && now - latest.CreatedAt < Cooldown) return Result<Unit>.Success(default);
        if (await resets.CountSinceAsync(user.Email, now.AddHours(-1), ct) >= MaxRequestsPerHour) return Result<Unit>.Success(default);

        var code = secrets.NewOtp();
        await resets.CreateAsync(new NewPasswordReset(user.Email, hasher.Hash(OtpPurpose, OtpKey(user.Email, code)), now + OtpLifetime, now), ct);
        await email.SendPasswordResetCodeAsync(user.Email, code, ct);

        return Result<Unit>.Success(default);
    }

    /// <summary>Returns the reset token ("verificationToken" for the front end).</summary>
    public async Task<Result<string>> VerifyAsync(string? emailInput, string? otpInput, CancellationToken ct)
    {
        var address = Input.Clean(emailInput);
        var code = Input.Clean(otpInput);
        if (address.Length == 0 || code.Length == 0) return new Error(ErrorKind.Validation, "auth.missing_fields", "Thiếu thông tin.");

        var now = clock.GetUtcNow().UtcDateTime;
        var open = await resets.FindOpenOtpAsync(address, now, ct);
        if (open is null || open.Attempts >= MaxAttempts) return OtpInvalid;

        if (!SameHash(hasher.Hash(OtpPurpose, OtpKey(open.Email, code)), open.OtpHash))
        {
            if (await resets.RecordFailedAttemptAsync(open.Id, ct) >= MaxAttempts) await resets.CloseAsync(open.Id, now, ct);
            return OtpInvalid;
        }

        var token = secrets.NewToken();
        var marked = await resets.TryMarkVerifiedAsync(open.Id, hasher.Hash(TokenPurpose, token), now + ResetTokenLifetime, now, ct);
        return marked ? Result<string>.Success(token) : OtpInvalid;
    }

    public async Task<Result<Unit>> ResetAsync(string? emailInput, string? newPassword, string? tokenInput, CancellationToken ct)
    {
        var address = Input.Clean(emailInput);
        var token = Input.Clean(tokenInput);
        var password = newPassword ?? string.Empty;

        if (address.Length == 0 || password.Length == 0 || token.Length == 0) return new Error(ErrorKind.Validation, "auth.missing_fields", "Thiếu thông tin.");
        if (password.Length < AuthService.MinPasswordLength) return new Error(ErrorKind.Validation, "auth.password_too_short", "Mật khẩu tối thiểu 8 ký tự.");
        if (Input.Utf8Bytes(password) > AuthService.MaxPasswordBytes) return new Error(ErrorKind.Validation, "auth.password_too_long", "Mật khẩu quá dài (tối đa 72 byte).");

        var now = clock.GetUtcNow().UtcDateTime;
        var record = await resets.FindByResetTokenAsync(hasher.Hash(TokenPurpose, token), ct);
        var valid = record is { UsedAt: null, VerifiedAt: not null, ResetExpiresAt: not null }
            && record.ResetExpiresAt.Value > now
            && string.Equals(record.Email, address, StringComparison.OrdinalIgnoreCase);
        if (!valid || record is null) return TokenInvalid;

        // Spend the token first: if two requests race, exactly one gets to change the password.
        if (!await resets.TryConsumeAsync(record.Id, now, ct)) return TokenInvalid;

        // Whole seconds: the token's issue time (iat) has second precision, so a login right after the reset is never mistaken for an old session.
        var changedAt = new DateTime(now.Ticks - now.Ticks % TimeSpan.TicksPerSecond, DateTimeKind.Utc);
        if (!await users.SetPasswordAsync(record.Email, passwords.Hash(password), changedAt, ct))
            return new Error(ErrorKind.NotFound, "auth.account_not_found", "Không tìm thấy tài khoản.");

        await resets.CloseAllAsync(record.Email, now, ct);
        return Result<Unit>.Success(default);
    }

    private static string OtpKey(string emailAddress, string code) => emailAddress.ToLowerInvariant() + "\n" + code;

    private static bool SameHash(string left, string right) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(left), Encoding.UTF8.GetBytes(right));
}

/// <summary>Cryptographic RNG: <see cref="RandomNumberGenerator.GetInt32(int, int)"/> has no modulo bias.</summary>
public sealed class CryptoSecretGenerator : ISecretGenerator
{
    public string NewOtp() => RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6", System.Globalization.CultureInfo.InvariantCulture);

    public string NewToken() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
