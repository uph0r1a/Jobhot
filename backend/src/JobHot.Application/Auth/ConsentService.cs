using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Auth;

public interface IConsentRepository
{
    /// <summary>The version of the legal texts the account accepted; null when there is no record.</summary>
    Task<string?> AcceptedVersionAsync(int userId, CancellationToken ct);

    Task AcceptAsync(int userId, string version, DateTime now, CancellationToken ct);
}

/// <summary>
/// SEC-20: accounts made before the consent box have no stored proof that their owner agreed to anything, and silence is not consent
/// (Law 91/2025/QH15, article 9). They are asked once; until they answer, routes that take in new personal data are refused.
/// </summary>
public sealed class ConsentService(IConsentRepository consents, TimeProvider clock)
{
    /// <summary>Any acceptance from the day the box went live counts. Move this forward only for a change that needs a new consent.</summary>
    public const string RequiredFrom = "2026-12-06";

    public async Task<bool> IsRequiredAsync(int userId, CancellationToken ct) =>
        await consents.AcceptedVersionAsync(userId, ct) is not { } version || string.CompareOrdinal(version, RequiredFrom) < 0;

    /// <summary>The caller names the version it showed, so nobody is recorded as agreeing to a text newer than the one on their screen.</summary>
    public async Task<Error?> AcceptAsync(int userId, string? version, CancellationToken ct)
    {
        if (version != LegalDocuments.Version)
            return new Error(ErrorKind.Conflict, "legal.version_changed", "Điều khoản vừa được cập nhật. Hãy tải lại trang rồi đọc lại.");
        await consents.AcceptAsync(userId, version, clock.GetUtcNow().UtcDateTime, ct);
        return null;
    }
}
