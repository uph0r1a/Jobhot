using JobHot.Application.Auth;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace JobHot.Infrastructure.Email;

public sealed class VerificationMailer(EmailQueue queue, IOptions<SmtpOptions> options, IServiceScopeFactory scopes, IHttpContextAccessor http) : IVerificationMailer
{
    public bool Enabled => !string.IsNullOrWhiteSpace(options.Value.Host) && Uri.TryCreate(options.Value.SiteUrl, UriKind.Absolute, out _);

    public async Task SendAsync(string toEmail, string path, CancellationToken ct)
    {
        var en = await new RecipientLanguage(scopes, http).IsEnglishAsync(toEmail, ct);
        var link = new Uri(new Uri(options.Value.SiteUrl!), path).AbsoluteUri;
        var text = en ? $"Confirm the e-mail address of your JobHot account (the link is valid for 24 hours): {link}\nIf you did not sign up, ignore this e-mail." : $"Xác nhận địa chỉ email cho tài khoản JobHot (liên kết có hiệu lực 24 giờ): {link}\nNếu bạn không đăng ký, hãy bỏ qua email này.";
        var encoded = System.Net.WebUtility.HtmlEncode(link);
        var html = en ? $"<p>Confirm the e-mail address of your JobHot account (the link is valid for 24 hours).</p><p><a href=\"{encoded}\">Confirm e-mail</a></p><p>If you did not sign up, ignore this e-mail.</p>" : $"<p>Xác nhận địa chỉ email cho tài khoản JobHot (liên kết có hiệu lực 24 giờ).</p><p><a href=\"{System.Net.WebUtility.HtmlEncode(link)}\">Xác nhận email</a></p><p>Nếu bạn không đăng ký, hãy bỏ qua email này.</p>";
        queue.TryEnqueue(new EmailMessage(toEmail, null, en ? "Confirm your e-mail - JobHot" : "Xác nhận email - JobHot", html, text));
    }
}
