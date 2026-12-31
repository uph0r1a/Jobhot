using System.Security.Cryptography;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Admin;

/// <summary>The new administrator and the one-time password the operator has to write down (GO-06).</summary>
public sealed record BootstrapAdminResult(int Id, string Email, string Password, bool Audited = true);

/// <summary>
/// Creates an administrator for the operator's command line (<c>admin create</c>). Public sign-up can never create one and the admin
/// API cannot promote anyone (ADR 0005), so on a fresh production database this is the only way to get the first administrator,
/// which is why the seed file's users must never be loaded there (GO-06, SEC-21).
/// The password is generated here, hashed with the same <see cref="IPasswordService"/> as every other account, and returned once;
/// it is not logged and not stored anywhere else.
/// </summary>
public sealed class AdminBootstrapService(IUserRepository users, IPasswordService passwords, IAuditLog audit, TimeProvider clock)
{
    public const int GeneratedPasswordLength = 24;
    public const string DefaultName = "Administrator";

    // No 0/O/1/l/I: the password is read off a terminal once and typed in. 56 symbols x 24 characters is about 139 bits.
    private const string Alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

    public async Task<Result<BootstrapAdminResult>> CreateAdminAsync(string? emailInput, string? nameInput, CancellationToken ct)
    {
        var address = Input.Clean(emailInput);
        var name = Input.Clean(nameInput);

        if (address.Length == 0)
            return new Error(ErrorKind.Validation, "admin.bootstrap_email_required", "An e-mail address is required.");
        if (!Input.IsValidEmail(address))
            return new Error(ErrorKind.Validation, "auth.invalid_email", "Email không hợp lệ.");
        if (name.Length == 0) name = DefaultName;
        if (name.Length > 100)
            return new Error(ErrorKind.Validation, "auth.name_too_long", "Họ tên tối đa 100 ký tự.");

        if (await users.EmailExistsAsync(address, ct))
            return new Error(ErrorKind.Conflict, "auth.email_taken", "Email này đã được sử dụng.");

        var password = GeneratePassword();
        var id = await users.CreateAsync(new NewUser(name, address, passwords.Hash(password), UserRole.Admin, null, null, null), ct);
        if (id is null)
            return new Error(ErrorKind.Conflict, "auth.email_taken", "Email này đã được sử dụng.");

        var audited = await AdminAccountService.TryAuditAsync(audit, clock, "admin.create", id.Value, address, "command line: administrator created", ct);
        return Result<BootstrapAdminResult>.Success(new BootstrapAdminResult(id.Value, address, password, audited));
    }

    /// <summary>A uniformly random password from an unambiguous alphabet (24 characters: above the 8-character minimum, below bcrypt's 72 bytes).</summary>
    public static string GeneratePassword()
    {
        var characters = new char[GeneratedPasswordLength];
        for (var i = 0; i < characters.Length; i++)
            characters[i] = Alphabet[RandomNumberGenerator.GetInt32(Alphabet.Length)];

        return new string(characters);
    }
}
