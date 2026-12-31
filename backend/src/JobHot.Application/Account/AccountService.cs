using System.Security.Cryptography;
using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Application.Files;
using JobHot.Domain;

namespace JobHot.Application.Account;

public sealed record SessionRow(string Id, string UserAgent, DateTime CreatedAt, DateTime ExpiresAt);

public sealed record PendingEmail(string Email, string CodeHash, int Attempts);

public interface IAccountRepository
{
    Task AddSessionAsync(int userId, SessionRow session, string tokenHash, CancellationToken ct);
    Task<bool> IsSessionLiveAsync(int userId, string tokenHash, DateTime now, CancellationToken ct);
    Task<bool> ExtendSessionAsync(int userId, string tokenHash, DateTime now, DateTime expiresAt, DateTime createdAfter, CancellationToken ct);
    Task<IReadOnlyList<SessionRow>> ListSessionsAsync(int userId, DateTime now, CancellationToken ct);
    /// <summary><paramref name="onlyId"/> ends one session; null ends every one except <paramref name="exceptId"/>.</summary>
    Task RevokeSessionsAsync(int userId, string? onlyId, string? exceptId, DateTime now, CancellationToken ct);
    Task ReplaceEmailChangeAsync(int userId, string email, string codeHash, DateTime now, DateTime expires, CancellationToken ct);
    Task<PendingEmail?> FindEmailChangeAsync(int userId, DateTime now, CancellationToken ct);
    Task RecordEmailChangeFailureAsync(int userId, CancellationToken ct);
    /// <summary>False when another account took the address in the meantime.</summary>
    Task<bool> ApplyEmailChangeAsync(int userId, string email, DateTime now, CancellationToken ct);
    Task<IReadOnlyDictionary<string, object?>> ExportAsync(int userId, CancellationToken ct);
    /// <summary>Removes the person's data and returns the storage keys of the files to delete.</summary>
    Task<IReadOnlyList<string>> EraseAsync(int userId, DateTime now, CancellationToken ct);
}

/// <summary>What a signed-in person does to their own account (FEAT-06): sessions, password, e-mail, export, deletion.</summary>
public sealed class AccountService(
    IAccountRepository accounts, IUserRepository users, IPasswordResetRepository resets, IPasswordService passwords,
    IHasher hasher, ISecretGenerator secrets, IEmailSender email, IFileStorage storage, TimeProvider clock,
    JobHot.Application.Notifications.INotifier? notifier = null)
{
    public static readonly TimeSpan CodeLifetime = TimeSpan.FromMinutes(15);
    public const int MaxCodeAttempts = 5;

    private static readonly Error WrongPassword = new(ErrorKind.Validation, "account.wrong_password", "Mật khẩu hiện tại không đúng.");
    private static readonly Error BadCode = new(ErrorKind.Validation, "account.code_invalid", "Mã xác nhận không đúng hoặc đã hết hạn.");
    private static readonly Error EmailTaken = new(ErrorKind.Conflict, "account.email_taken", "Email này đã được sử dụng.");

    public async Task<string> StartSessionAsync(int userId, string? userAgent, TimeSpan lifetime, CancellationToken ct)
    {
        var id = Guid.NewGuid().ToString("N");
        var now = Now();
        var agent = userAgent is { Length: > 200 } ? userAgent[..200] : userAgent ?? "";
        await accounts.AddSessionAsync(userId, new SessionRow(id, agent, now, now + lifetime), SessionHash(id), ct);
        return id;
    }

    /// <summary>FEAT-12: moves a live session's end forward. A session older than 30 days is not renewed: sign in again.</summary>
    public Task<bool> ExtendSessionAsync(int userId, string sessionId, TimeSpan lifetime, CancellationToken ct)
    {
        var now = Now();
        return accounts.ExtendSessionAsync(userId, SessionHash(sessionId), now, now + lifetime, now.AddDays(-30), ct);
    }

    public async Task<bool> IsSessionLiveAsync(int userId, string? sessionId, CancellationToken ct) =>
        sessionId is { Length: > 0 } && await accounts.IsSessionLiveAsync(userId, SessionHash(sessionId), Now(), ct);

    public async Task<IReadOnlyList<SessionRow>> ListSessionsAsync(int userId, CancellationToken ct)
    {
        // A password change ends older sessions (SEC-16), so they are not listed.
        var changed = (await users.GetAccountStateAsync(userId, ct))?.PasswordChangedAt;
        return (await accounts.ListSessionsAsync(userId, Now(), ct)).Where(s => changed is null || s.CreatedAt >= changed).ToList();
    }

    public Task EndSessionAsync(int userId, string sessionId, CancellationToken ct) => accounts.RevokeSessionsAsync(userId, sessionId, null, Now(), ct);

    /// <summary>Ends every session but <paramref name="keep"/> (FEAT-18).</summary>
    public Task EndOtherSessionsAsync(int userId, string? keep, CancellationToken ct) =>
        accounts.RevokeSessionsAsync(userId, null, keep, Now(), ct);

    public Task EndAllSessionsAsync(int userId, CancellationToken ct) => accounts.RevokeSessionsAsync(userId, null, null, Now(), ct);

    /// <summary>Ends every session; the caller then starts a new one for the browser that asked.</summary>
    public async Task<Result<AuthenticatedUser>> ChangePasswordAsync(int userId, string? current, string? next, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(userId, ct);
        if (user is null || !passwords.Verify(current ?? "", user.PasswordHash)) return WrongPassword;

        var password = next ?? "";
        if (PasswordRules.Check(password) is { } weak) return weak;

        var now = Now();
        if (!await users.SetPasswordAsync(user.Email, passwords.Hash(password), now, ct)) return WrongPassword;
        await accounts.RevokeSessionsAsync(userId, null, null, now, ct);
        await resets.CloseAllAsync(user.Email, now, ct);
        return Result<AuthenticatedUser>.Success(new AuthenticatedUser(user.Id, user.Email, user.Role, user.FullName, user.Industry, user.Company, user.Avatar));
    }

    /// <summary>Sends a code to the NEW address; nothing changes until it comes back.</summary>
    public async Task<Result<Unit>> RequestEmailChangeAsync(int userId, string? newEmail, string? password, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(userId, ct);
        if (user is null || !passwords.Verify(password ?? "", user.PasswordHash)) return WrongPassword;

        var address = Input.Clean(newEmail);
        if (!Input.IsValidEmail(address)) return new Error(ErrorKind.Validation, "auth.invalid_email", "Email không hợp lệ.");
        if (await users.EmailUsedByOtherAsync(address, userId, ct)) return EmailTaken;

        var code = secrets.NewOtp();
        var now = Now();
        await accounts.ReplaceEmailChangeAsync(userId, address, CodeHash(userId, address, code), now, now + CodeLifetime, ct);
        await email.SendEmailChangeCodeAsync(address, code, ct);
        return Result<Unit>.Success(default);
    }

    public async Task<Result<string>> ConfirmEmailChangeAsync(int userId, string? code, string? sessionId, CancellationToken ct)
    {
        var now = Now();
        var pending = await accounts.FindEmailChangeAsync(userId, now, ct);
        if (pending is null || pending.Attempts >= MaxCodeAttempts) return BadCode;

        var given = CodeHash(userId, pending.Email, Input.Clean(code));
        if (!CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(given), Encoding.UTF8.GetBytes(pending.CodeHash)))
        {
            await accounts.RecordEmailChangeFailureAsync(userId, ct);
            return BadCode;
        }

        var old = (await users.FindByIdAsync(userId, ct))?.Email;
        if (old is null || !await accounts.ApplyEmailChangeAsync(userId, pending.Email, now, ct)) return EmailTaken;

        await resets.CloseAllAsync(old, now, ct);
        await accounts.RevokeSessionsAsync(userId, null, sessionId, now, ct);
        await email.SendEmailChangedNoticeAsync(old, ct);
        return Result<string>.Success(pending.Email);
    }

    public Task<IReadOnlyDictionary<string, object?>> ExportAsync(int userId, CancellationToken ct) => accounts.ExportAsync(userId, ct);

    public async Task<Result<Unit>> DeleteAsync(int userId, string? password, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(userId, ct);
        if (user is null || !passwords.Verify(password ?? "", user.PasswordHash)) return WrongPassword;
        if (user.Role == UserRole.Admin) return new Error(ErrorKind.Forbidden, "account.admin_protected", "Không thể tự xóa tài khoản quản trị.");

        await resets.CloseAllAsync(user.Email, Now(), ct);
        var live = notifier is null || user.Role != UserRole.Employer ? [] : await notifier.LiveJobsOfAsync(userId);
        foreach (var key in await accounts.EraseAsync(userId, Now(), ct)) await storage.DeleteAsync(key, ct);
        if (notifier is not null)
            foreach (var jobId in live) await notifier.JobClosedAsync(jobId);
        return Result<Unit>.Success(default);
    }

    // Whole seconds, like the token's issue time and the DATETIME columns.
    private DateTime Now()
    {
        var now = clock.GetUtcNow().UtcDateTime;
        return new DateTime(now.Ticks - now.Ticks % TimeSpan.TicksPerSecond, DateTimeKind.Utc);
    }

    private string SessionHash(string id) => hasher.Hash("session", id);

    private string CodeHash(int userId, string address, string code) => hasher.Hash("email-change", $"{userId}\n{address.ToLowerInvariant()}\n{code}");
}
