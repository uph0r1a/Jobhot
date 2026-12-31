using JobHot.Application.Abstractions;
using JobHot.Application.Account;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Auth;

/// <summary>What an outside provider says about the person, after the API has checked that it came from that provider.</summary>
public sealed record ExternalIdentity(string Provider, string Subject, string Email, bool EmailVerified, string? Name);

public interface IExternalLoginRepository
{
    Task<int?> FindUserIdAsync(string provider, string subject, CancellationToken ct);

    /// <summary>Idempotent: linking the same identity again is not an error.</summary>
    Task LinkAsync(int userId, string provider, string subject, DateTime now, CancellationToken ct);

    Task<IReadOnlyList<string>> ProvidersAsync(int userId, CancellationToken ct);

    Task UnlinkAsync(int userId, string provider, CancellationToken ct);
}

/// <param name="PasswordRemoved">True when an existing password account was linked and its password stopped working.</param>
public sealed record ExternalSignIn(AuthenticatedUser User, bool PasswordRemoved);

/// <summary>
/// Signs a person in with an outside account (FEAT-18). An identity that was linked before goes to its account. Otherwise the provider's
/// verified e-mail decides: a matching account is linked, or a job-seeker account is created.
/// </summary>
public sealed class ExternalSignInService(
    IExternalLoginRepository links, IUserRepository users, IPasswordService passwords, ISecretGenerator secrets,
    IAccountRepository accounts, IPasswordResetRepository resets, TwoFactorService twoFactor, IEmailSender email, TimeProvider clock)
{
    private static readonly Error Unverified = new(ErrorKind.Forbidden, "external.email_unverified", "Nhà cung cấp chưa xác minh email này.");
    private static readonly Error UsePassword = new(ErrorKind.Forbidden, "external.use_password", "Tài khoản này cần đăng nhập bằng mật khẩu.");
    private static readonly Error Suspended = new(ErrorKind.Forbidden, "auth.suspended", "Tài khoản của bạn đã bị khóa.");

    public async Task<Result<ExternalSignIn>> SignInAsync(ExternalIdentity identity, CancellationToken ct)
    {
        var address = Input.Clean(identity.Email);
        if (identity.Subject.Length is 0 or > 190) return Unverified;

        if (identity.Provider == "google" && (!identity.EmailVerified || !Input.IsValidEmail(address))) return Unverified;

        var now = Now();
        var removed = false;
        var user = await links.FindUserIdAsync(identity.Provider, identity.Subject, ct) is { } linked ? await users.FindByIdAsync(linked, ct) : null;

        if (user is null)
        {
            // Only Google proves who owns an address; the others sign in to accounts linked from Settings (NEW-231).
            if (identity.Provider != "google") return new Error(ErrorKind.Forbidden, "external.not_linked", "Hãy đăng nhập bằng email rồi liên kết trong phần Cài đặt.");
            user = await users.FindByEmailAsync(address, ct);
            if (user is not null)
            {
                // Administrators sign in with a password and a code only; an account protected by a second step is never linked by e-mail alone.
                if (user.Role == UserRole.Admin || await twoFactor.IsEnabledAsync(user.Id, ct)) return UsePassword;
                if (user.Status == UserStatus.Suspended) return Suspended;

                // Sign-up does not prove who owns an address, so whoever set this password may not be its owner (account pre-hijacking). The
                // provider has just proved the owner: the old password and every session stop working. "Forgot password" sets a new one.
                await users.SetPasswordAsync(user.Email, passwords.Hash(secrets.NewToken()), now, ct);
                await accounts.RevokeSessionsAsync(user.Id, null, null, now, ct);
                await resets.CloseAllAsync(user.Email, now, ct);
                removed = true;
            }
            else
            {
                var name = Input.SafeName(identity.Name, 100);
                if (name.Length == 0) name = Input.SafeName(address[..address.IndexOf('@')], 100);
                if (name.Length == 0) name = "JobHot";
                var created = await users.CreateAsync(new NewUser(name, address, passwords.Hash(secrets.NewToken()), UserRole.User, null, null, null, LegalDocuments.Version, now), ct);
                if (created is not { } id || (user = await users.FindByIdAsync(id, ct)) is null) return UsePassword;
                await email.SendWelcomeAsync(address, name, ct);
            }

            await links.LinkAsync(user.Id, identity.Provider, identity.Subject, now, ct);
        }

        if (user.Status == UserStatus.Suspended) return Suspended;
        if (user.Role == UserRole.Admin) return UsePassword;

        return Result<ExternalSignIn>.Success(new ExternalSignIn(
            new AuthenticatedUser(user.Id, user.Email, user.Role, user.FullName, user.Industry, user.Company, user.Avatar), removed));
    }

    /// <summary>Adds the identity to the signed-in account. Null on success.</summary>
    public async Task<Error?> LinkAsync(int userId, ExternalIdentity identity, CancellationToken ct)
    {
        if (identity.Subject.Length is 0 or > 190) return Unverified;
        var user = await users.FindByIdAsync(userId, ct);
        if (user is null || user.Role == UserRole.Admin) return UsePassword;
        if (user.Status == UserStatus.Suspended) return Suspended;
        if (await links.FindUserIdAsync(identity.Provider, identity.Subject, ct) is { } owner && owner != userId && await users.FindByIdAsync(owner, ct) is not null)
            return new Error(ErrorKind.Conflict, "external.already_linked", "Tài khoản này đã liên kết với người khác.");
        await links.LinkAsync(userId, identity.Provider, identity.Subject, Now(), ct);
        return null;
    }

    public Task<IReadOnlyList<string>> ProvidersAsync(int userId, CancellationToken ct) => links.ProvidersAsync(userId, ct);

    public Task UnlinkAsync(int userId, string provider, CancellationToken ct) => links.UnlinkAsync(userId, provider, ct);

    /// <summary>NEW-231: a new account for a Facebook or Zalo identity, once the address is proven. An existing account is never linked this way.</summary>
    public async Task<Result<AuthenticatedUser>> RegisterAsync(string provider, string subject, string? name, string address, CancellationToken ct)
    {
        if (await users.FindByEmailAsync(address, ct) is not null || await links.FindUserIdAsync(provider, subject, ct) is { } owner && await users.FindByIdAsync(owner, ct) is not null)
            return UsePassword;
        var now = Now();
        var display = Input.Clean(name);
        if (display.Length == 0) display = address[..address.IndexOf('@')];
        if (display.Length > 100) display = display[..100];
        var created = await users.CreateAsync(new NewUser(display, address, passwords.Hash(secrets.NewToken()), UserRole.User, null, null, null, LegalDocuments.Version, now), ct);
        if (created is not { } id || await users.FindByIdAsync(id, ct) is not { } user) return UsePassword;
        await links.LinkAsync(id, provider, subject, now, ct);
        await email.SendWelcomeAsync(address, display, ct);
        return Result<AuthenticatedUser>.Success(new AuthenticatedUser(user.Id, user.Email, user.Role, user.FullName, user.Industry, user.Company, user.Avatar));
    }

    private DateTime Now()
    {
        var now = clock.GetUtcNow().UtcDateTime;
        return new DateTime(now.Ticks - now.Ticks % TimeSpan.TicksPerSecond, DateTimeKind.Utc);
    }
}
