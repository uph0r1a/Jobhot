using System.Text.RegularExpressions;

namespace JobHot.Application.Employer;

/// <summary>
/// NEW-126: evidence shown to the administrator who verifies an employer. Both values are typed by the employer and sign-up does not
/// prove ownership of an e-mail address, so neither one ever verifies an account by itself.
/// </summary>
public static partial class CompanyChecks
{
    private static readonly HashSet<string> FreeMail = new(StringComparer.OrdinalIgnoreCase)
    {
        "gmail.com", "yahoo.com", "yahoo.com.vn", "outlook.com", "hotmail.com", "live.com", "icloud.com", "proton.me", "protonmail.com",
    };

    /// <summary>Format of a Vietnamese tax code: 10 digits, or 10 digits plus a 3-digit branch suffix.</summary>
    public static bool IsTaxCode(string value) => TaxCode().IsMatch(value);

    public static bool EmailMatchesWebsite(string? email, string? website)
    {
        if (email is null || !Uri.TryCreate(website, UriKind.Absolute, out var uri)) return false;
        var domain = email[(email.LastIndexOf('@') + 1)..].ToLowerInvariant();
        var host = uri.Host.ToLowerInvariant();
        if (host.StartsWith("www.", StringComparison.Ordinal)) host = host[4..];
        if (!host.Contains('.') || FreeMail.Contains(domain)) return false;
        return domain == host || domain.EndsWith("." + host, StringComparison.Ordinal);
    }

    [GeneratedRegex(@"^[0-9]{10}(-[0-9]{3})?\z", RegexOptions.CultureInvariant)]
    private static partial Regex TaxCode();
}
