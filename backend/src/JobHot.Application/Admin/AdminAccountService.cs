using JobHot.Application.Abstractions;
using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Admin;

public interface IAdminAccountRepository
{
    /// <summary>Lets a suspended administrator sign in again. Administrators only.</summary>
    Task ReactivateAsync(int userId, CancellationToken ct);
}

/// <summary>The new one-time password. <c>Reactivated</c>: the account was suspended and is active again. <c>Audited</c>: false when the audit entry could not be written.</summary>
public sealed record AdminResetResult(int Id, string Email, string Password, bool Reactivated, bool Audited);

public sealed record AdminSuspendResult(int Id, string Email, bool Audited);

/// <summary>
/// NEW-128: the break-glass commands for an administrator that was lost or taken over (<c>admin reset-password</c>, <c>admin suspend</c>). The admin API
/// refuses to touch administrators (NEW-118), so without these the only remedy was hand-written SQL. They act on administrator accounts only and are
/// reachable from the command line of the API host, never over HTTP.
/// </summary>
public sealed class AdminAccountService(
    IUserRepository users, IAdminAccountRepository admins, IPasswordService passwords, IPasswordResetRepository resets, ITwoFactorRepository twoFactor, IAuditLog audit, TimeProvider clock)
{
    /// <summary>The audit log's <c>admin_id</c> for an action taken on the command line: no signed-in administrator did it, and real ids start at 1.</summary>
    public const int CommandLineActor = 0;

    public async Task<Result<AdminResetResult>> ResetPasswordAsync(string? emailInput, CancellationToken ct)
    {
        var found = await FindAdminAsync(emailInput, ct);
        if (!found.IsSuccess) return found.Error;
        var user = found.Value;

        var now = clock.GetUtcNow().UtcDateTime;
        var password = AdminBootstrapService.GeneratePassword();

        // Before the password: if this fails nothing has changed, and no generated password is lost.
        await resets.CloseAllAsync(user.Email, now, ct);

        // Whole seconds, like the reset by e-mail: every session issued before this moment is dead (SEC-16).
        var changedAt = new DateTime(now.Ticks - now.Ticks % TimeSpan.TicksPerSecond, DateTimeKind.Utc);
        if (!await users.SetPasswordAsync(user.Email, passwords.Hash(password), changedAt, ct))
            return NotFound();

        // FEAT-18: whoever took the account over may have added their own second step. After the password, so a failure here only means running it again.
        await twoFactor.RemoveAsync(user.Id, ct);

        // Last: the account becomes usable again only once it is secured.
        var reactivate = user.Status == UserStatus.Suspended;
        if (reactivate) await admins.ReactivateAsync(user.Id, ct);

        var details = "command line: new password, sessions ended, two-step sign-in removed" + (reactivate ? ", status: suspended → active" : "");
        var audited = await TryAuditAsync(audit, clock, "admin.reset_password", user.Id, user.Email, details, ct);
        return Result<AdminResetResult>.Success(new AdminResetResult(user.Id, user.Email, password, reactivate, audited));
    }

    public async Task<Result<AdminSuspendResult>> SuspendAsync(string? emailInput, CancellationToken ct)
    {
        var found = await FindAdminAsync(emailInput, ct);
        if (!found.IsSuccess) return found.Error;
        var user = found.Value;

        switch (await users.SuspendAdminAsync(user.Id, clock.GetUtcNow().UtcDateTime, ct))
        {
            case SuspendAdminOutcome.NotFound:
                return NotFound();
            case SuspendAdminOutcome.AlreadySuspended:
                return new Error(ErrorKind.Conflict, "admin.already_suspended", "This administrator is already suspended.");
            case SuspendAdminOutcome.LastActiveAdmin:
                return new Error(ErrorKind.Conflict, "admin.last_active_admin", "This is the only active administrator. Create another one first (admin create), then suspend this one.");
        }

        var audited = await TryAuditAsync(audit, clock, "admin.suspend", user.Id, user.Email, "command line: status: active → suspended", ct);
        return Result<AdminSuspendResult>.Success(new AdminSuspendResult(user.Id, user.Email, audited));
    }

    /// <summary>
    /// Writes the entry after the change. A failure is reported, not thrown: the change has happened, and throwing would hide a password that exists nowhere else.
    /// </summary>
    internal static async Task<bool> TryAuditAsync(IAuditLog audit, TimeProvider clock, string action, int userId, string email, string details, CancellationToken ct)
    {
        try
        {
            var label = email.Length > 255 ? email[..255] : email;
            await audit.RecordAsync(new AuditEntry(CommandLineActor, action, "user", userId, label, details, clock.GetUtcNow().UtcDateTime), ct);
            return true;
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            return false;
        }
    }

    private static Error NotFound() => new(ErrorKind.NotFound, "admin.account_not_found", "No account has this e-mail address.");

    private async Task<Result<User>> FindAdminAsync(string? emailInput, CancellationToken ct)
    {
        var address = Input.Clean(emailInput);
        if (address.Length == 0) return new Error(ErrorKind.Validation, "admin.account_email_required", "An e-mail address is required.");

        var user = await users.FindByEmailAsync(address, ct);
        if (user is null) return NotFound();
        if (user.Role != UserRole.Admin)
            return new Error(ErrorKind.Forbidden, "admin.not_an_admin", "This account is not an administrator. Manage it in the admin screen.");

        return Result<User>.Success(user);
    }
}
