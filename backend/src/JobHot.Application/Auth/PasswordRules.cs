using System.Text;
using JobHot.Application.Common;

namespace JobHot.Application.Auth;

/// <summary>
/// BUG-24: the one rule for a password a person chooses (sign-up, reset, change). Signing in never applies it, so older passwords keep
/// working. The web app repeats the two length rules (<c>src/lib/validation.ts</c>; shared cases in <c>backend/tests/contract</c>); the
/// breached list is judged here only. No rules about character classes: length and "not already leaked" are what protect.
/// </summary>
public static class PasswordRules
{
    public const int MinLength = 8;

    /// <summary>bcrypt reads no further, so anything beyond would silently not count.</summary>
    public const int MaxBytes = 72;

    private static readonly Lazy<HashSet<string>> Breached = new(() =>
    {
        using var stream = typeof(PasswordRules).Assembly.GetManifestResourceStream("breached-passwords.txt")
            ?? throw new InvalidOperationException("The breached password list is not embedded.");
        using var reader = new StreamReader(stream, Encoding.UTF8);
        var words = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        while (reader.ReadLine() is { } line)
            if (line.Length > 0) words.Add(line);
        return words;
    });

    public static Error? Check(string password)
    {
        if (password.EnumerateRunes().Count() < MinLength)
            return new Error(ErrorKind.Validation, "auth.password_too_short", "Mật khẩu tối thiểu 8 ký tự.");
        if (Input.Utf8Bytes(password) > MaxBytes)
            return new Error(ErrorKind.Validation, "auth.password_too_long", "Mật khẩu quá dài (tối đa 72 byte).");
        return Breached.Value.Contains(password)
            ? new Error(ErrorKind.Validation, "auth.password_breached", "Mật khẩu này đã từng bị lộ trên Internet. Hãy chọn mật khẩu khác.")
            : null;
    }
}
