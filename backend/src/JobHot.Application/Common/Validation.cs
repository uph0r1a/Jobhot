using System.Text;
using System.Text.RegularExpressions;

namespace JobHot.Application.Common;

public readonly record struct Unit;

/// <summary>Input hygiene shared by every use case: NFC-normalise + trim, then validate (AGENTS.md).</summary>
public static partial class Input
{
    public const int MaxEmailLength = 254; // the width of every email column (backend/db/011_email_width.sql)
    public const int MaxAvatarBytes = 2 * 1024 * 1024;
    public const int MaxCvBytes = 5 * 1024 * 1024; // the same as MAX_CV_SIZE in src/lib/formSchemas.ts

    public static string Clean(string? value) => (value ?? string.Empty).Normalize(NormalizationForm.FormC).Trim();

    public static string? CleanOrNull(string? value)
    {
        var text = Clean(value);
        return text.Length == 0 ? null : text;
    }

    public static bool IsValidEmail(string value) => value.Length <= MaxEmailLength && EmailShape.IsMatch(value);

    /// <summary>
    /// NEW-53: the one e-mail rule, the same as in <c>src/lib/validation.ts</c> and checked on both sides against
    /// <c>backend/tests/contract/email-cases.json</c>. Dot-separated parts on both sides of one <c>@</c>, a dot after it, and no blank,
    /// invisible or punctuation characters that would need quoting.
    /// </summary>
    private static readonly Regex EmailShape = new(
        @"^[^\p{C}\p{Z}@""(),:;<>[\]\\.]+(\.[^\p{C}\p{Z}@""(),:;<>[\]\\.]+)*@[^\p{C}\p{Z}@""(),:;<>[\]\\.]+(\.[^\p{C}\p{Z}@""(),:;<>[\]\\.]+)+\z",
        RegexOptions.CultureInvariant, TimeSpan.FromSeconds(1));

    /// <summary>Header gate for an avatar data URL (the bytes are checked by magic number in <c>FileStore</c>); the size cap is applied by the caller.</summary>

    /// <summary>
    /// A person's or a company's name (NEW-111): at least one letter or digit, and nothing that is markup, invisible control or a change of
    /// writing direction. Output is still escaped wherever a name is shown; this keeps such text out of exports and of readers yet to be written.
    /// Zero-width joiners stay allowed because emoji are built with them. Lengths are judged by the caller (the column widths differ).
    /// </summary>
    public static bool IsValidName(string value) =>
        value.Any(char.IsLetterOrDigit) && !value.Any(c => c is '<' or '>' || IsForbiddenInName(c));

    private static bool IsForbiddenInName(char c) => char.IsControl(c) || c is '\u2028' or '\u2029' or (>= '\u202A' and <= '\u202E') or (>= '\u2066' and <= '\u2069');

    /// <summary>For a name that arrives from an outside provider and cannot be sent back: the unusable characters are dropped.</summary>
    public static string SafeName(string? value, int max)
    {
        var name = new string(Clean(value).Where(c => c is not ('<' or '>') && !IsForbiddenInName(c)).ToArray()).Trim();
        if (name.Length > max) name = name[..(char.IsHighSurrogate(name[max - 1]) ? max - 1 : max)].TrimEnd(); // never half an emoji
        return IsValidName(name) ? name : string.Empty;
    }

    public const string InvalidNameMessage = "Tên phải có ít nhất một chữ hoặc số và không được chứa dấu < > hay ký tự điều khiển.";

    public static int Utf8Bytes(string value) => Encoding.UTF8.GetByteCount(value);

    // Only the header is inspected: the payload can be megabytes long. Whether it really is an image is decided by its magic number.
}
