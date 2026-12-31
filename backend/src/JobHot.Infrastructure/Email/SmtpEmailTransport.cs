using System.Net;
using System.Net.Mail;
using System.Net.Mime;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace JobHot.Infrastructure.Email;

/// <summary>
/// Plain SMTP through the framework's <see cref="SmtpClient"/> (no extra package). Credentials come from configuration
/// (<c>Email:Smtp:*</c>, user-secrets or environment variables) — never from source code (SEC-03).
/// </summary>
public sealed class SmtpEmailTransport(IOptions<SmtpOptions> options) : IEmailTransport
{
    public async Task SendAsync(EmailMessage message, CancellationToken ct)
    {
        var settings = options.Value;

        using var mail = new MailMessage
        {
            From = new MailAddress(settings.FromAddress, settings.FromName),
            Subject = message.Subject,
            SubjectEncoding = System.Text.Encoding.UTF8,
            BodyEncoding = System.Text.Encoding.UTF8,
            Body = message.TextBody,
        };
        if (message.ReplyTo is not null) mail.ReplyToList.Add(new MailAddress(message.ReplyTo));
        mail.To.Add(message.ToName is null ? new MailAddress(message.To) : new MailAddress(message.To, message.ToName));
        mail.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(message.HtmlBody, System.Text.Encoding.UTF8, MediaTypeNames.Text.Html));

        using var client = new SmtpClient(settings.Host!, settings.Port) { EnableSsl = settings.EnableSsl, Timeout = 20_000 };
        if (!string.IsNullOrEmpty(settings.User)) client.Credentials = new NetworkCredential(settings.User, settings.Password);

        await client.SendMailAsync(mail, ct);
    }
}

/// <summary>
/// Used while no SMTP host is configured. Nothing is sent. Only in the Development environment is the plain-text body
/// (which contains the reset code) written to the log, so the flow can be tried locally; elsewhere nothing but the
/// fact that a message was skipped is logged.
/// </summary>
public sealed partial class LoggingEmailTransport(IHostEnvironment environment, ILogger<LoggingEmailTransport> logger) : IEmailTransport
{
    public Task SendAsync(EmailMessage message, CancellationToken ct)
    {
        if (environment.IsDevelopment()) LogDevelopment(message.Subject, message.TextBody);
        else LogSkipped(message.Subject);

        return Task.CompletedTask;
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "No SMTP host configured (Email:Smtp:Host); e-mail not sent: {Subject}.")]
    private partial void LogSkipped(string subject);

    [LoggerMessage(Level = LogLevel.Warning, Message = "No SMTP host configured; development mail \"{Subject}\": {Body}")]
    private partial void LogDevelopment(string subject, string body);
}
