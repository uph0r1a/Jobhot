using System.Net;

namespace JobHot.Infrastructure.Email;

/// <summary>The two mails the application sends. Every value that comes from a person is HTML-encoded.</summary>
internal static class EmailTemplates
{
    public static EmailMessage PasswordResetCode(string toEmail, string code)
    {
        var html =
            "<div style='font-family:sans-serif'><h2 style='color:#7c3aed'>JobHot</h2><p>Mã OTP của bạn:</p>" +
            $"<h1 style='letter-spacing:8px;color:#111'>{WebUtility.HtmlEncode(code)}</h1>" +
            "<p style='color:#6b7280;font-size:13px'>Hiệu lực 5 phút. Không chia sẻ mã này.</p></div>";
        var text = $"Mã OTP của bạn: {code} (có hiệu lực 5 phút). Không chia sẻ mã này với bất kỳ ai.";

        return new EmailMessage(toEmail, null, "Mã xác nhận JobHot", html, text);
    }

    public static EmailMessage Welcome(string toEmail, string toName, string? siteUrl)
    {
        var safeName = WebUtility.HtmlEncode(toName);
        var loginUrl = Uri.TryCreate(siteUrl, UriKind.Absolute, out var site) && (site.Scheme == Uri.UriSchemeHttp || site.Scheme == Uri.UriSchemeHttps)
            ? new Uri(site, "/login").ToString()
            : null;

        var button = loginUrl is null
            ? string.Empty
            : $"<a href='{WebUtility.HtmlEncode(loginUrl)}' style='display:inline-block;margin-top:16px;padding:12px 28px;background:#7c3aed;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold'>Đăng nhập ngay →</a>";

        var html =
            "<div style='font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px'><h2 style='color:#7c3aed'>JobHot</h2>" +
            $"<h3>Chào mừng, {safeName}!</h3><p>Tài khoản của bạn đã được tạo thành công trên <strong>JobHot</strong>.</p>" +
            "<p>Bạn có thể bắt đầu tìm kiếm việc làm hoặc đăng tin tuyển dụng ngay bây giờ.</p>" + button +
            "<p style='margin-top:24px;color:#9ca3af;font-size:12px'>Nếu bạn không đăng ký tài khoản này, hãy bỏ qua email này.</p></div>";
        var text = $"Chào mừng, {toName}! Tài khoản của bạn đã được tạo thành công trên JobHot." + (loginUrl is null ? string.Empty : $" Đăng nhập: {loginUrl}");

        return new EmailMessage(toEmail, toName, "Chào mừng bạn đến với JobHot!", html, text);
    }
}
