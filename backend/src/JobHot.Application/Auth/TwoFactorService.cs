using System.Security.Cryptography;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;

namespace JobHot.Application.Auth;

/// <summary>Encrypts the TOTP secret before it is stored.</summary>
public interface ISecretProtector
{
    string Protect(byte[] secret);
    byte[] Unprotect(string protectedSecret);
}

public sealed record TwoFactorRow(string Secret, bool Enabled, DateTime? LockedUntil);

public interface ITwoFactorRepository
{
    Task<TwoFactorRow?> FindAsync(int userId, CancellationToken ct);

    /// <summary>Stores a secret that is not yet enabled, replacing an earlier pending one.</summary>
    Task SavePendingAsync(int userId, string secret, DateTime now, CancellationToken ct);

    Task EnableAsync(int userId, long usedStep, IReadOnlyList<string> recoveryHashes, DateTime now, CancellationToken ct);

    /// <summary>Removes the secret and the recovery codes.</summary>
    Task RemoveAsync(int userId, CancellationToken ct);

    /// <summary>Atomically records a used time step; false when that step or a later one was already used (replay).</summary>
    Task<bool> TryUseStepAsync(int userId, long step, CancellationToken ct);

    /// <summary>Atomically spends a recovery code; false when unknown or already spent.</summary>
    Task<bool> TryUseRecoveryCodeAsync(int userId, string codeHash, DateTime now, CancellationToken ct);

    /// <summary>Counts a wrong code; at <paramref name="limit"/> the count restarts and the account is locked until <paramref name="until"/>.</summary>
    Task RecordFailureAsync(int userId, int limit, DateTime until, CancellationToken ct);

    Task ClearFailuresAsync(int userId, CancellationToken ct);

    Task<int> CountRecoveryCodesAsync(int userId, CancellationToken ct);
}

public sealed record TwoFactorSetup(string Secret, string Uri);

/// <summary>Optional two-step sign-in with an authenticator app (FEAT-18). Administrators have to use it.</summary>
public sealed class TwoFactorService(ITwoFactorRepository repository, IUserRepository users, IPasswordService passwords, ISecretProtector protector, IHasher hasher, TimeProvider clock)
{
    public const int MaxFailures = 5;
    public const int RecoveryCodeCount = 10;
    public static readonly TimeSpan LockTime = TimeSpan.FromMinutes(15);
    private const string Alphabet = "abcdefghjkmnpqrstuvwxyz23456789";  // pragma: allowlist secret

    public static readonly Error Required = new(ErrorKind.Unauthorized, "auth.two_factor_required", "Nhập mã 6 số từ ứng dụng xác thực (hoặc một mã khôi phục).");
    private static readonly Error Invalid = new(ErrorKind.Unauthorized, "auth.two_factor_invalid", "Mã xác thực không đúng hoặc đã được dùng.");
    private static readonly Error Locked = new(ErrorKind.Forbidden, "auth.two_factor_locked", "Nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.");
    private static readonly Error WrongPassword = new(ErrorKind.Validation, "account.wrong_password", "Mật khẩu hiện tại không đúng.");
    private static readonly Error AlreadyOn = new(ErrorKind.Conflict, "account.two_factor_already_enabled", "Xác thực 2 bước đang bật.");

    public async Task<bool> IsEnabledAsync(int userId, CancellationToken ct) => (await repository.FindAsync(userId, ct))?.Enabled == true;

    public async Task<(bool Enabled, int RecoveryCodesLeft)> StatusAsync(int userId, CancellationToken ct) =>
        await IsEnabledAsync(userId, ct) ? (true, await repository.CountRecoveryCodesAsync(userId, ct)) : (false, 0);

    /// <summary>The second step of a sign-in: a current authenticator code or an unused recovery code.</summary>
    public async Task<Error?> CheckAsync(int userId, string? code, CancellationToken ct)
    {
        var row = await repository.FindAsync(userId, ct);
        if (row is not { Enabled: true }) return null;

        var given = Normalize(code);
        if (given.Length == 0) return Required;

        var now = clock.GetUtcNow();
        if (row.LockedUntil > now.UtcDateTime) return Locked;

        var accepted = given.Length == 6
            ? Totp.Match(protector.Unprotect(row.Secret), given, now) is { } step && await repository.TryUseStepAsync(userId, step, ct)
            : await repository.TryUseRecoveryCodeAsync(userId, RecoveryHash(userId, given), now.UtcDateTime, ct);

        if (!accepted)
        {
            await repository.RecordFailureAsync(userId, MaxFailures, now.UtcDateTime + LockTime, ct);
            return Invalid;
        }

        await repository.ClearFailuresAsync(userId, ct);
        return null;
    }

    public async Task<Result<TwoFactorSetup>> SetupAsync(int userId, string? password, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(userId, ct);
        if (user is null || !passwords.Verify(password ?? "", user.PasswordHash)) return WrongPassword;
        if (await IsEnabledAsync(userId, ct)) return AlreadyOn;

        var secret = Totp.NewSecret();
        await repository.SavePendingAsync(userId, protector.Protect(secret), clock.GetUtcNow().UtcDateTime, ct);
        var text = Totp.Base32(secret);
        return Result<TwoFactorSetup>.Success(new TwoFactorSetup(text, $"otpauth://totp/JobHot:{Uri.EscapeDataString(user.Email)}?secret={text}&issuer=JobHot"));
    }

    /// <summary>Turns it on once the app has proved it holds the secret. The recovery codes are returned this one time.</summary>
    public async Task<Result<IReadOnlyList<string>>> EnableAsync(int userId, string? code, CancellationToken ct)
    {
        var row = await repository.FindAsync(userId, ct);
        if (row is null) return new Error(ErrorKind.Validation, "account.two_factor_not_started", "Hãy bắt đầu thiết lập trước.");
        if (row.Enabled) return AlreadyOn;

        var now = clock.GetUtcNow();
        if (Totp.Match(protector.Unprotect(row.Secret), Normalize(code), now) is not { } step)
            return new Error(ErrorKind.Validation, "account.two_factor_code_invalid", "Mã không đúng. Hãy kiểm tra giờ trên điện thoại và thử mã mới.");

        var codes = Enumerable.Range(0, RecoveryCodeCount).Select(_ => RandomNumberGenerator.GetString(Alphabet, 10)).ToList();
        await repository.EnableAsync(userId, step, codes.Select(c => RecoveryHash(userId, c)).ToList(), now.UtcDateTime, ct);
        return Result<IReadOnlyList<string>>.Success(codes.Select(c => $"{c[..5]}-{c[5..]}").ToList());
    }

    public async Task<Error?> DisableAsync(int userId, string? password, string? code, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(userId, ct);
        if (user is null || !passwords.Verify(password ?? "", user.PasswordHash)) return WrongPassword;
        if (await CheckAsync(userId, code, ct) is { } error)
            return new Error(ErrorKind.Validation, "account.two_factor_code_invalid", error.Message);

        await repository.RemoveAsync(userId, ct);
        return null;
    }

    private string RecoveryHash(int userId, string code) => hasher.Hash("recovery", $"{userId}\n{code}");

    private static string Normalize(string? code) =>
        code is null || code.Length > 40 ? "" : string.Concat(code.Where(c => !char.IsWhiteSpace(c) && c != '-')).ToLowerInvariant();
}
