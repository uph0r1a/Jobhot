using System.Net;
using JobHot.Application.Push;

namespace JobHot.Infrastructure.Email;

/// <summary>The mails the application sends. Every value that comes from a person is HTML-encoded.</summary>
internal static class EmailTemplates
{
    public static EmailMessage PasswordResetCode(string toEmail, string code, bool en = false)
    {
        var html =
            $"<div style='font-family:sans-serif'><h2 style='color:#7c3aed'>JobHot</h2><p>{(en ? "Your code:" : "Mã OTP của bạn:")}</p>" +
            $"<h1 style='letter-spacing:8px;color:#111'>{WebUtility.HtmlEncode(code)}</h1>" +
            $"<p style='color:#6b7280;font-size:13px'>{(en ? "Valid for 5 minutes. Do not share this code." : "Hiệu lực 5 phút. Không chia sẻ mã này.")}</p></div>";
        var text = en ? $"Your code: {code} (valid for 5 minutes). Never share it with anyone." : $"Mã OTP của bạn: {code} (có hiệu lực 5 phút). Không chia sẻ mã này với bất kỳ ai.";

        return new EmailMessage(toEmail, null, en ? "Your JobHot code" : "Mã xác nhận JobHot", html, text);
    }

    public static EmailMessage EmailChangeCode(string toEmail, string code, bool en = false)
    {
        var text = en ? $"Code to confirm the new e-mail address of your JobHot account: {code} (valid for 15 minutes). If you did not ask for this, ignore this e-mail." : $"Mã xác nhận email mới cho tài khoản JobHot: {code} (có hiệu lực 15 phút). Nếu bạn không yêu cầu, hãy bỏ qua email này.";
        return new EmailMessage(toEmail, null, en ? "Confirm your new e-mail on JobHot" : "Xác nhận email mới trên JobHot", $"<p>{WebUtility.HtmlEncode(text)}</p>", text);
    }

    public static EmailMessage EmailChanged(string toEmail, bool en = false)
    {
        var text = en ? "The sign-in e-mail of your JobHot account was just changed to another address. If this was not you, contact the administrator at once." : "Email đăng nhập của tài khoản JobHot vừa được đổi sang địa chỉ khác. Nếu không phải bạn, hãy liên hệ quản trị viên ngay.";
        return new EmailMessage(toEmail, null, en ? "Your JobHot account e-mail was changed" : "Email tài khoản JobHot đã được đổi", $"<p>{WebUtility.HtmlEncode(text)}</p>", text);
    }

    /// <summary>FEAT-02: an employer's own words, framed so the candidate knows who sent them and that JobHot did not write them.</summary>
    public static EmailMessage CandidateMessage(string toEmail, string replyTo, string company, string jobTitle, string subject, string body, bool en = false)
    {
        var text = en ? $"{company} sent you a message about the position \"{jobTitle}\":\n\n{body}\n\n--\nWritten by the employer and sent through JobHot. A reply goes straight to the employer. JobHot never asks you to pay." : $"{company} gửi cho bạn một thư về vị trí \"{jobTitle}\":\n\n{body}\n\n--\nThư do nhà tuyển dụng viết và gửi qua JobHot. Trả lời thư này sẽ đến thẳng nhà tuyển dụng. JobHot không bao giờ yêu cầu bạn nộp tiền.";
        return new EmailMessage(toEmail, null, subject, $"<p>{WebUtility.HtmlEncode(text).Replace("\n", "<br>")}</p>", text, replyTo);
    }

    public static EmailMessage ApplicationReceived(string toEmail, string jobTitle, string company, string? siteUrl, bool en = false) =>
        en ? Branded(toEmail, null, "We sent your application - JobHot", "Application sent",
            [$"Your application for \"{jobTitle}\" at {company} has been sent.", "We will tell you when the employer updates its status."],
            Link(siteUrl, "/applications"), "See your applications")
        : Branded(toEmail, null, "Đã nhận đơn ứng tuyển của bạn - JobHot", "Đã nhận đơn ứng tuyển",
            [$"Đơn ứng tuyển vị trí \"{jobTitle}\" tại {company} đã được gửi.", "Chúng tôi sẽ báo cho bạn khi nhà tuyển dụng cập nhật trạng thái."],
            Link(siteUrl, "/applications"), "Xem đơn ứng tuyển");

    public static EmailMessage ApplicationStatus(string toEmail, string jobTitle, string statusLabel, string? siteUrl, bool en = false) =>
        en ? Branded(toEmail, null, "Your application was updated - JobHot", "Application updated",
            [$"Your application for \"{jobTitle}\" is now: {PushSender.English(statusLabel)}.", "Open \"Applications\" on JobHot for details."],
            Link(siteUrl, "/applications"), "See your applications")
        : Branded(toEmail, null, "Đơn ứng tuyển có cập nhật - JobHot", "Đơn ứng tuyển có cập nhật",
            [$"Đơn ứng tuyển vị trí \"{jobTitle}\" đã chuyển sang: {statusLabel}.", "Mở mục \"Đơn ứng tuyển\" trên JobHot để xem chi tiết."],
            Link(siteUrl, "/applications"), "Xem đơn ứng tuyển");

    public static EmailMessage ExternalSignUp(string toEmail, string link, bool en = false) =>
        en ? Branded(toEmail, null, "Finish signing up - JobHot", "Confirm your e-mail",
            ["Open the link below in the same browser you used to sign up. It is valid for 30 minutes."],
            link, "Finish signing up", "If you did not ask for this, ignore this e-mail.")
        : Branded(toEmail, null, "Hoàn tất đăng ký - JobHot", "Xác nhận email của bạn",
            ["Mở liên kết dưới đây bằng đúng trình duyệt bạn vừa dùng để đăng ký. Liên kết có hiệu lực trong 30 phút."],
            link, "Hoàn tất đăng ký", "Nếu bạn không yêu cầu, hãy bỏ qua email này.");

    public static EmailMessage JobApproved(string toEmail, string jobTitle, string? siteUrl, bool en = false) =>
        en ? Branded(toEmail, null, "Your job post was approved - JobHot", "Job post approved",
            [$"Your job post \"{jobTitle}\" was approved and is now live on JobHot."],
            Link(siteUrl, "/employer"), "Manage your job posts")
        : Branded(toEmail, null, "Tin tuyển dụng đã được duyệt - JobHot", "Tin đã được duyệt",
            [$"Tin tuyển dụng \"{jobTitle}\" đã được duyệt và đang hiển thị trên JobHot."],
            Link(siteUrl, "/employer"), "Mở trang quản lý tin đăng");

    public static EmailMessage JobRejected(string toEmail, string jobTitle, string reason, string? siteUrl, bool en = false) =>
        en ? Branded(toEmail, null, "Your job post was not approved - JobHot", "Job post not approved",
            [$"Your job post \"{jobTitle}\" was not approved.", $"Reason: {reason}", "Edit the post, then choose \"Submit for review again\" on the job management page."],
            Link(siteUrl, "/employer"), "Edit the post")
        : Branded(toEmail, null, "Tin tuyển dụng chưa được duyệt - JobHot", "Tin chưa được duyệt",
            [$"Tin tuyển dụng \"{jobTitle}\" chưa được duyệt.", $"Lý do: {reason}", "Hãy sửa tin rồi chọn \"Gửi duyệt lại\" trong trang quản lý tin đăng."],
            Link(siteUrl, "/employer"), "Sửa tin đăng");

    public static EmailMessage Welcome(string toEmail, string toName, string? siteUrl, bool en = false) =>
        en ? Branded(toEmail, toName, "Welcome to JobHot!", $"Welcome, {toName}!",
            ["Your JobHot account has been created.", "You can start looking for jobs or post a vacancy right away."],
            Link(siteUrl, "/login"), "Sign in", "If you did not create this account, ignore this e-mail.")
        : Branded(toEmail, toName, "Chào mừng bạn đến với JobHot!", $"Chào mừng, {toName}!",
            ["Tài khoản của bạn đã được tạo thành công trên JobHot.", "Bạn có thể bắt đầu tìm kiếm việc làm hoặc đăng tin tuyển dụng ngay bây giờ."],
            Link(siteUrl, "/login"), "Đăng nhập ngay", "Nếu bạn không đăng ký tài khoản này, hãy bỏ qua email này.");

    /// <summary>Null when no usable site address is configured: the mail then has no button.</summary>
    private static string? Link(string? siteUrl, string path) =>
        Uri.TryCreate(siteUrl, UriKind.Absolute, out var site) && (site.Scheme == Uri.UriSchemeHttp || site.Scheme == Uri.UriSchemeHttps)
            ? new Uri(site, path).ToString()
            : null;

    /// <summary>
    /// The one layout of the FEAT-16 mails (Ember colours, inline styles because mail clients drop style sheets). Every argument is plain text and is
    /// encoded here; the plain-text body says the same things.
    /// </summary>
    private static EmailMessage Branded(string toEmail, string? toName, string subject, string heading, string[] paragraphs, string? url, string action, string? footer = null)
    {
        static string Encode(string value) => WebUtility.HtmlEncode(value).Replace("\n", "<br>");

        var button = url is null
            ? string.Empty
            : $"<p><a href='{WebUtility.HtmlEncode(url)}' style='display:inline-block;margin-top:8px;padding:12px 24px;background:#FF5A1F;color:#1A1410;border-radius:10px;text-decoration:none;font-weight:bold'>{Encode(action)}</a></p>";
        var html =
            "<div style='font-family:sans-serif;color:#1A1410;max-width:480px;margin:0 auto;padding:24px'>" +
            "<p style='margin:0;color:#B83B08;font-size:20px;font-weight:bold'>JobHot</p>" +
            $"<h2 style='font-size:20px'>{Encode(heading)}</h2>" +
            string.Concat(paragraphs.Select(p => $"<p style='line-height:1.5'>{Encode(p)}</p>")) + button +
            (footer is null ? string.Empty : $"<p style='margin-top:24px;color:#5F534A;font-size:12px'>{Encode(footer)}</p>") +
            "</div>";

        var text = string.Join("\n\n", new[] { heading }.Concat(paragraphs))
            + (url is null ? string.Empty : $"\n\n{action}: {url}")
            + (footer is null ? string.Empty : $"\n\n{footer}");

        return new EmailMessage(toEmail, toName, subject, html, text);
    }
}
