using System.Net;
using System.Text;
using JobHot.Application.Alerts;
using Microsoft.Extensions.Options;

namespace JobHot.Infrastructure.Email;

/// <summary>The job alert digest (FEAT-15). It calls the transport directly: the command that sends it exits, so a background queue would lose mail.</summary>
internal sealed class JobAlertMailer(IEmailTransport transport, IOptions<SmtpOptions> options, RecipientLanguage language) : IJobAlertMailer
{
    public async Task SendAsync(string toEmail, string toName, IReadOnlyList<AlertSection> sections, CancellationToken ct)
    {
        var en = await language.IsEnglishAsync(toEmail, ct);
        var greeting = en ? $"Hi {toName}, there are new jobs for you:" : $"Chào {toName}, có việc làm mới cho bạn:";
        var unsubscribe = en ? "Stop e-mails for this search" : "Ngừng nhận email cho tìm kiếm này";
        var site = new Uri(options.Value.SiteUrl!, UriKind.Absolute);
        var html = new StringBuilder($"<div style='font-family:sans-serif'><h2>JobHot</h2><p>{WebUtility.HtmlEncode(greeting)}</p>");
        var text = new StringBuilder($"{greeting}\n");

        foreach (var section in sections)
        {
            var stop = new Uri(site, section.UnsubscribePath).AbsoluteUri;
            html.Append($"<h3>{WebUtility.HtmlEncode(section.Label)}</h3><ul>");
            text.Append($"\n{section.Label}\n");
            foreach (var job in section.Jobs)
            {
                // the page reads the id from the end of the address and fills in the title itself (NEW-114)
                var link = new Uri(site, $"/jobs/{job.Id}").AbsoluteUri;
                html.Append($"<li><a href='{WebUtility.HtmlEncode(link)}'>{WebUtility.HtmlEncode(job.Title)}</a> · {WebUtility.HtmlEncode(job.Company)} · {WebUtility.HtmlEncode(job.Location)}</li>");
                text.Append($"- {job.Title} · {job.Company} · {job.Location}: {link}\n");
            }

            html.Append($"</ul><p style='font-size:12px'><a href='{WebUtility.HtmlEncode(stop)}'>{unsubscribe}</a></p>");
            text.Append($"{unsubscribe}: {stop}\n");
        }

        html.Append("</div>");
        await transport.SendAsync(new EmailMessage(toEmail, toName, en ? "New jobs for your search" : "Việc làm mới cho tìm kiếm của bạn", html.ToString(), text.ToString()), ct);
    }
}
