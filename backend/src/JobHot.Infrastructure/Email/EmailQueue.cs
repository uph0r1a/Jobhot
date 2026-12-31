using System.Threading.Channels;
using JobHot.Application.Abstractions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace JobHot.Infrastructure.Email;

/// <summary>The thing that actually delivers a message (SMTP, or a log line when no provider is configured).</summary>
public interface IEmailTransport
{
    Task SendAsync(EmailMessage message, CancellationToken ct);
}

/// <summary>In-process queue between the request that wants a mail sent and the background worker that sends it.</summary>
public sealed class EmailQueue
{
    private readonly Channel<EmailMessage> _channel = Channel.CreateBounded<EmailMessage>(new BoundedChannelOptions(1000)
    {
        FullMode = BoundedChannelFullMode.DropWrite,
        SingleReader = true,
    });

    /// <summary>False when the queue is full (the mail is dropped; the caller must not fail because of it).</summary>
    public bool TryEnqueue(EmailMessage message) => _channel.Writer.TryWrite(message);

    public IAsyncEnumerable<EmailMessage> ReadAllAsync(CancellationToken ct) => _channel.Reader.ReadAllAsync(ct);
}

/// <summary>
/// Hands mail to the queue and returns at once, so the response time of "forgot password" is the same for every
/// address (NEW-11) and a slow or broken mail server cannot make a request fail.
/// </summary>
public sealed class QueuedEmailSender(EmailQueue queue, IOptions<SmtpOptions> options, ILogger<QueuedEmailSender> logger, RecipientLanguage language) : IEmailSender
{
    public async Task SendWelcomeAsync(string toEmail, string toName, CancellationToken ct) =>
        await Enqueue(EmailTemplates.Welcome(toEmail, toName, options.Value.SiteUrl, await language.IsEnglishAsync(toEmail, ct)));

    public async Task SendPasswordResetCodeAsync(string toEmail, string code, CancellationToken ct) =>
        await Enqueue(EmailTemplates.PasswordResetCode(toEmail, code, await language.IsEnglishAsync(toEmail, ct)));

    public async Task SendEmailChangeCodeAsync(string toEmail, string code, CancellationToken ct) =>
        await Enqueue(EmailTemplates.EmailChangeCode(toEmail, code, await language.IsEnglishAsync(toEmail, ct)));

    public async Task SendEmailChangedNoticeAsync(string toEmail, CancellationToken ct) =>
        await Enqueue(EmailTemplates.EmailChanged(toEmail, await language.IsEnglishAsync(toEmail, ct)));

    public async Task SendJobRejectedAsync(string toEmail, string jobTitle, string reason, CancellationToken ct) =>
        await Enqueue(EmailTemplates.JobRejected(toEmail, jobTitle, reason, options.Value.SiteUrl, await language.IsEnglishAsync(toEmail, ct)));

    public async Task SendApplicationReceivedAsync(string toEmail, string jobTitle, string company, CancellationToken ct) =>
        await Enqueue(EmailTemplates.ApplicationReceived(toEmail, jobTitle, company, options.Value.SiteUrl, await language.IsEnglishAsync(toEmail, ct)));

    public async Task SendExternalSignUpAsync(string toEmail, string link, CancellationToken ct) =>
        await Enqueue(EmailTemplates.ExternalSignUp(toEmail, link, await language.IsEnglishAsync(toEmail, ct)));

    public async Task SendJobApprovedAsync(string toEmail, string jobTitle, CancellationToken ct) =>
        await Enqueue(EmailTemplates.JobApproved(toEmail, jobTitle, options.Value.SiteUrl, await language.IsEnglishAsync(toEmail, ct)));

    public async Task SendApplicationStatusAsync(string toEmail, string jobTitle, string statusLabel, CancellationToken ct) =>
        await Enqueue(EmailTemplates.ApplicationStatus(toEmail, jobTitle, statusLabel, options.Value.SiteUrl, await language.IsEnglishAsync(toEmail, ct)));

    public async Task<bool> SendCandidateMessageAsync(string toEmail, string replyTo, string company, string jobTitle, string subject, string body, CancellationToken ct) =>
        queue.TryEnqueue(EmailTemplates.CandidateMessage(toEmail, replyTo, company, jobTitle, subject, body, await language.IsEnglishAsync(toEmail, ct)));

    private Task Enqueue(EmailMessage message)
    {
        if (!queue.TryEnqueue(message)) logger.LogWarning("E-mail queue is full; a message was dropped.");
        return Task.CompletedTask;
    }
}

/// <summary>Delivers queued mail one by one. A failure is logged (without the recipient or the body) and never stops the worker.</summary>
public sealed partial class EmailDispatcher(EmailQueue queue, IEmailTransport transport, ILogger<EmailDispatcher> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await foreach (var message in queue.ReadAllAsync(stoppingToken))
            {
                try
                {
                    await transport.SendAsync(message, stoppingToken);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    return;
                }
                catch (Exception exception)
                {
                    LogSendFailed(exception);
                }
            }
        }
        catch (OperationCanceledException)
        {
            // shutting down
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Sending an e-mail failed.")]
    private partial void LogSendFailed(Exception exception);
}
