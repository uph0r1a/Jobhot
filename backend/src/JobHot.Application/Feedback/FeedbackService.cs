using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;

namespace JobHot.Application.Feedback;

/// <summary>The two anonymous "tell us something" forms: the contact form and the site rating.</summary>
public sealed class FeedbackService(IFeedbackRepository feedback)
{
    public const int MaxMessageLength = 5_000;
    public const int MaxCommentLength = 1_000;
    private const int MaxIpLength = 45;

    public async Task<Result<Unit>> SubmitContactAsync(string? name, string? email, string? message, string? ip, CancellationToken ct)
    {
        // The name and e-mail end up in mail headers later, so line breaks are removed up front (header injection).
        var cleanName = SingleLine(name);
        var cleanEmail = SingleLine(email);
        var cleanMessage = Input.Clean(message);

        if (cleanName.Length == 0 || cleanEmail.Length == 0 || cleanMessage.Length == 0)
            return Invalid("contact.missing_fields", "Vui lòng điền đầy đủ thông tin.");
        if (!Input.IsValidEmail(cleanEmail)) return Invalid("auth.invalid_email", "Email không hợp lệ.");
        if (cleanName.Length > 100) return Invalid("contact.name_too_long", "Họ tên tối đa 100 ký tự.");
        if (cleanMessage.Length > MaxMessageLength) return Invalid("contact.message_too_long", "Nội dung tối đa 5.000 ký tự.");

        await feedback.AddContactMessageAsync(new NewContactMessage(cleanName, cleanEmail, cleanMessage, Truncate(ip)), ct);
        return Result<Unit>.Success(default);
    }

    public async Task<Result<Unit>> SubmitRatingAsync(int rating, string? comment, string? ip, CancellationToken ct)
    {
        if (rating is < 1 or > 5) return Invalid("rating.out_of_range", "Điểm đánh giá phải từ 1 đến 5.");

        var cleanComment = Input.CleanOrNull(comment);
        if (cleanComment is { Length: > MaxCommentLength }) return Invalid("rating.comment_too_long", "Nhận xét tối đa 1.000 ký tự.");

        await feedback.AddRatingAsync(new NewRating(rating, cleanComment, Truncate(ip)), ct);
        return Result<Unit>.Success(default);
    }

    /// <summary>NFC-normalise, turn every run of whitespace/line breaks into one space, trim.</summary>
    private static string SingleLine(string? value)
    {
        var builder = new StringBuilder();
        var lastWasSpace = false;
        foreach (var c in Input.Clean(value))
        {
            if (char.IsWhiteSpace(c) || char.IsControl(c))
            {
                if (!lastWasSpace) builder.Append(' ');
                lastWasSpace = true;
            }
            else
            {
                builder.Append(c);
                lastWasSpace = false;
            }
        }

        return builder.ToString().Trim();
    }

    private static string? Truncate(string? ip) => string.IsNullOrEmpty(ip) ? null : ip.Length <= MaxIpLength ? ip : ip[..MaxIpLength];

    private static Error Invalid(string code, string message) => new(ErrorKind.Validation, code, message);
}
