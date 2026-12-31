using System.Net;
using JobHot.Application.Reminders;
using Microsoft.Extensions.Options;

namespace JobHot.Infrastructure.Email;

/// <summary>Sends at once, like the job alerts: the command line run ends before a queue would be drained.</summary>
internal sealed class ReminderMailer(IEmailTransport transport, IOptions<SmtpOptions> options, RecipientLanguage language) : IReminderMailer
{
    public async Task SendAsync(string toEmail, string kind, string jobTitle, int days, CancellationToken ct)
    {
        var en = await language.IsEnglishAsync(toEmail, ct);
        var deadline = kind == ReminderService.Deadline;
        var subject = deadline
            ? (en ? "A saved job closes soon - JobHot" : "Việc đã lưu sắp hết hạn - JobHot")
            : (en ? "An application is waiting - JobHot" : "Hồ sơ đang chờ bạn xem - JobHot");
        var line = deadline
            ? (en ? $"\"{jobTitle}\" closes in {days} day(s)." : $"\"{jobTitle}\" còn {days} ngày để ứng tuyển.")
            : (en ? $"An application for \"{jobTitle}\" has waited more than {days} days." : $"Một đơn ứng tuyển \"{jobTitle}\" đã chờ hơn {days} ngày.");
        var url = (options.Value.SiteUrl?.TrimEnd('/') ?? string.Empty) + (deadline ? "/saved" : "/employer");
        var off = en ? "Turn these off in Account settings." : "Bạn có thể tắt nhắc nhở trong Cài đặt tài khoản.";

        await transport.SendAsync(new EmailMessage(toEmail, null, subject,
            $"<p>{WebUtility.HtmlEncode(line)}</p><p><a href='{WebUtility.HtmlEncode(url)}'>JobHot</a></p><p>{WebUtility.HtmlEncode(off)}</p>",
            $"{line}\n\n{url}\n\n{off}"), ct);
    }
}
