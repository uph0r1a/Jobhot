using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;

using JobHot.Domain;

namespace JobHot.Application.Feedback;

/// <summary>The two anonymous "tell us something" forms: the contact form and the site rating.</summary>
public sealed class FeedbackService(IFeedbackRepository feedback, TimeProvider clock)
{
    public const int MaxMessageLength = 5_000;
    public const int MaxCommentLength = 1_000;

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
        if (!Input.IsValidName(cleanName)) return Invalid("input.invalid_name", Input.InvalidNameMessage);
        if (cleanMessage.Length > MaxMessageLength) return Invalid("contact.message_too_long", "Nội dung tối đa 5.000 ký tự.");

        await feedback.AddContactMessageAsync(new NewContactMessage(cleanName, cleanEmail, cleanMessage, IpMinimiser.Minimise(ip)), ct);
        return Result<Unit>.Success(default);
    }

    public async Task<Result<RatingSave>> SubmitRatingAsync(int rating, string? comment, CancellationToken ct, string? submissionId = null)
    {
        if (rating is < 1 or > 5) return Result<RatingSave>.Failure(Invalid("rating.out_of_range", "Điểm đánh giá phải từ 1 đến 5."));

        var cleanComment = Input.CleanOrNull(comment);
        if (cleanComment is { Length: > MaxCommentLength }) return Result<RatingSave>.Failure(Invalid("rating.comment_too_long", "Nhận xét tối đa 1.000 ký tự."));

        string? key = null;
        if (!string.IsNullOrEmpty(submissionId))
        {
            if (!Guid.TryParseExact(submissionId, "D", out var id))
                return Result<RatingSave>.Failure(Invalid("rating.invalid_submission", "Không gửi được đánh giá."));
            key = id.ToString("D");
        }

        var saved = await feedback.SaveRatingAsync(new NewRating(rating, cleanComment, key), clock.GetUtcNow().UtcDateTime, ct);
        return saved == RatingSave.Locked
            ? Result<RatingSave>.Failure(new Error(ErrorKind.Conflict, "rating.locked", "Đánh giá này đã quá 24 giờ nên không sửa được nữa."))
            : Result<RatingSave>.Success(saved);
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

    private static Error Invalid(string code, string message) => new(ErrorKind.Validation, code, message);

    public const int FeaturedCount = 6;

    public Task<IReadOnlyList<RatingRow>> FeaturedAsync(CancellationToken ct) => feedback.ListFeaturedRatingsAsync(FeaturedCount, ct);
}
