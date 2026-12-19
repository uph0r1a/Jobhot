using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Application.Files;
using JobHot.Domain;

namespace JobHot.Application.Auth;

public sealed record AuthenticatedUser(int Id, string Email, UserRole Role, string Name, string? Industry, string? Company, string? Avatar);

public sealed record RegisterRequest(string? FullName, string? Email, string? Password, string? Role, string? Industry, string? Company, string? Avatar, bool AcceptTerms = false);

public sealed class AuthService(IUserRepository users, IPasswordService passwords, PasswordTimingDecoy decoy, IEmailSender email, FileStore files)
{
    public const int MinPasswordLength = 8;
    public const int MaxPasswordBytes = 72; // bcrypt silently ignores everything after 72 bytes

    public async Task<Result<AuthenticatedUser>> LoginAsync(string? emailInput, string? password, CancellationToken ct)
    {
        var address = Clean(emailInput);
        if (address.Length == 0 || string.IsNullOrEmpty(password))
            return new Error(ErrorKind.Validation, "auth.missing_credentials", "Vui lòng nhập đủ thông tin.");

        var user = await users.FindByEmailAsync(address, ct);
        var passwordOk = passwords.Verify(password, user?.PasswordHash ?? decoy.Hash);

        if (user is null || !passwordOk)
            return new Error(ErrorKind.Unauthorized, "auth.invalid_credentials", "Email hoặc mật khẩu không đúng.");

        if (user.Status == UserStatus.Suspended)
            return new Error(ErrorKind.Forbidden, "auth.suspended", "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.");

        await UpgradeHashIfOldAsync(user, password, ct);

        return Result<AuthenticatedUser>.Success(ToAuthenticated(user));
    }

    /// <summary>
    /// NEW-09: the password just verified, so this is the one moment the plain text is available to write a stronger hash. A failure here must never
    /// fail the login (the old hash still works), so everything except cancellation is swallowed; the next login tries again.
    /// </summary>
    private async Task UpgradeHashIfOldAsync(User user, string password, CancellationToken ct)
    {
        if (!passwords.NeedsRehash(user.PasswordHash)) return;

        try
        {
            await users.UpgradePasswordHashAsync(user.Id, user.PasswordHash, passwords.Hash(password), ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // intentionally ignored: see summary
        }
    }

    public async Task<Result<UserRole>> RegisterAsync(RegisterRequest request, CancellationToken ct)
    {
        var fullName = Clean(request.FullName);
        var address = Clean(request.Email);
        var password = request.Password ?? string.Empty;

        if (fullName.Length == 0 || address.Length == 0 || password.Length == 0)
            return new Error(ErrorKind.Validation, "auth.missing_fields", "Thiếu thông tin bắt buộc.");
        if (!request.AcceptTerms)
            return new Error(ErrorKind.Validation, "auth.consent_required", "Vui lòng đồng ý với Điều khoản sử dụng và Chính sách quyền riêng tư để tạo tài khoản.");
        if (!Input.IsValidEmail(address))
            return new Error(ErrorKind.Validation, "auth.invalid_email", "Email không hợp lệ.");
        if (password.Length < MinPasswordLength)
            return new Error(ErrorKind.Validation, "auth.password_too_short", "Mật khẩu tối thiểu 8 ký tự.");
        if (Input.Utf8Bytes(password) > MaxPasswordBytes)
            return new Error(ErrorKind.Validation, "auth.password_too_long", "Mật khẩu quá dài (tối đa 72 byte).");
        if (fullName.Length > 100)
            return new Error(ErrorKind.Validation, "auth.name_too_long", "Họ tên tối đa 100 ký tự.");

        var industry = NullIfEmpty(Clean(request.Industry));
        var company = NullIfEmpty(Clean(request.Company));
        if (industry is { Length: > 100 } || company is { Length: > 200 })
            return new Error(ErrorKind.Validation, "auth.field_too_long", "Ngành nghề hoặc tên công ty quá dài.");

        if (await users.EmailExistsAsync(address, ct))
            return new Error(ErrorKind.Conflict, "auth.email_taken", "Email này đã được sử dụng.");

        // Public sign-up can only create seekers or employers — never admins. Anything else (the front end sends
        // "job_seeker") is a seeker, exactly like the PHP API.
        var role = string.Equals(request.Role, "employer", StringComparison.Ordinal) ? UserRole.Employer : UserRole.User;

        // An unusable avatar is ignored (as before); a valid one is stored before the account row that points at it.
        PreparedUpload? avatar = null;
        if (!string.IsNullOrEmpty(request.Avatar))
        {
            var prepared = files.Prepare(FileKinds.Avatar, request.Avatar, null);
            if (prepared.IsSuccess) avatar = prepared.Value;
        }

        if (avatar is not null) await files.SaveAsync(avatar, ct);

        int? id;
        try
        {
            id = await users.CreateAsync(new NewUser(fullName, address, passwords.Hash(password), role, industry, company, avatar?.Metadata, LegalDocuments.Version, DateTime.UtcNow), ct);
        }
        catch (Exception)
        {
            await files.DiscardAsync([avatar]);
            throw;
        }

        if (id is null)
        {
            await files.DiscardAsync([avatar]);
            return new Error(ErrorKind.Conflict, "auth.email_taken", "Email này đã được sử dụng.");
        }

        await email.SendWelcomeAsync(address, fullName, ct);

        return Result<UserRole>.Success(role);
    }

    /// <summary>Re-reads the user for a token-authenticated request so suspension and role changes apply immediately (SEC-09).</summary>
    public async Task<Result<AuthenticatedUser>> GetCurrentAsync(int userId, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(userId, ct);
        if (user is null || user.Status == UserStatus.Suspended)
            return new Error(ErrorKind.Unauthorized, "auth.session_invalid", "Phiên đăng nhập không còn hợp lệ.");

        return Result<AuthenticatedUser>.Success(ToAuthenticated(user));
    }

    private static AuthenticatedUser ToAuthenticated(User user) =>
        new(user.Id, user.Email, user.Role, user.FullName, user.Industry, user.Company, user.Avatar);

    private static string Clean(string? value) => Input.Clean(value);

    private static string? NullIfEmpty(string value) => value.Length == 0 ? null : value;

}

/// <summary>
/// A real bcrypt hash that is verified when the e-mail is unknown, so "no such user" and "wrong password" take the same
/// time. Computed once per process (a singleton), not per request.
/// </summary>
public sealed class PasswordTimingDecoy(IPasswordService passwords)
{
    public string Hash { get; } = passwords.Hash(Guid.NewGuid().ToString("N"));
}
