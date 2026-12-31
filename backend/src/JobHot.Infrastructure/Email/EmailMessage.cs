namespace JobHot.Infrastructure.Email;

/// <summary>A ready-to-send message. <paramref name="TextBody"/> is the plain-text alternative of <paramref name="HtmlBody"/>.</summary>
public sealed record EmailMessage(string To, string? ToName, string Subject, string HtmlBody, string TextBody, string? ReplyTo = null);

public sealed class SmtpOptions
{
    public const string Section = "Email:Smtp";

    /// <summary>Empty = no provider configured: messages are not sent (development logs the code instead).</summary>
    public string? Host { get; init; }

    public int Port { get; init; } = 587;

    /// <summary>STARTTLS on port 587 / implicit TLS on 465. Leave on; turn off only for a local test server such as MailHog.</summary>
    public bool EnableSsl { get; init; } = true;

    public string? User { get; init; }

    public string? Password { get; init; }

    public string FromAddress { get; init; } = "noreply@jobhot.vn";

    public string FromName { get; init; } = "JobHot";

    /// <summary>Public address of the web site; used for the "log in" button of the welcome mail (the button is left out when empty).</summary>
    public string? SiteUrl { get; init; }
}
