using JobHot.Infrastructure.Email;
using Xunit;

namespace JobHot.Infrastructure.Tests;

/// <summary>FEAT-24: every mail has a Vietnamese (default) and an English version.</summary>
public sealed class EmailLanguageTests
{
    private const string To = "a@b.vn";
    private const string Site = "https://jobhot.vn";

    [Fact]
    public void Every_template_changes_with_the_language()
    {
        Func<bool, EmailMessage>[] templates =
        [
            en => EmailTemplates.PasswordResetCode(To, "123456", en),
            en => EmailTemplates.EmailChangeCode(To, "123456", en),
            en => EmailTemplates.EmailChanged(To, en),
            en => EmailTemplates.ApplicationReceived(To, "Dev", "ACME", Site, en),
            en => EmailTemplates.ApplicationStatus(To, "Dev", "Phỏng vấn", Site, en),
            en => EmailTemplates.ExternalSignUp(To, Site, en),
            en => EmailTemplates.JobApproved(To, "Dev", Site, en),
            en => EmailTemplates.JobRejected(To, "Dev", "salary", Site, en),
            en => EmailTemplates.Welcome(To, "An", Site, en),
        ];

        Assert.All(templates, template =>
        {
            var (vietnamese, english) = (template(false), template(true));
            Assert.NotEqual(vietnamese.Subject, english.Subject);
            Assert.NotEqual(vietnamese.TextBody, english.TextBody);
        });
        Assert.Contains("Interview", EmailTemplates.ApplicationStatus(To, "Dev", "Phỏng vấn", Site, true).TextBody, StringComparison.Ordinal);
    }

    [Fact]
    public void An_employers_own_words_are_not_translated()
    {
        var mail = EmailTemplates.CandidateMessage(To, "hr@acme.vn", "ACME", "Dev", "Xin chào", "Nội dung", true);

        Assert.Equal("Xin chào", mail.Subject);
        Assert.Contains("Nội dung", mail.TextBody, StringComparison.Ordinal);
    }
}
