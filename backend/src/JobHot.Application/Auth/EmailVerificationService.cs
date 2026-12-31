using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;

namespace JobHot.Application.Auth;

public sealed record VerificationAccount(int UserId, string Email, bool Required);

public interface IEmailVerificationRepository
{
    Task<VerificationAccount?> FindAsync(int userId, CancellationToken ct);
    Task<VerificationAccount?> FindByEmailAsync(string email, CancellationToken ct);
    Task RequireAsync(int userId, CancellationToken ct);
    Task MarkVerifiedAsync(int userId, DateTime now, CancellationToken ct);
}

public interface IVerificationMailer
{
    /// <summary>False when mail cannot reach anyone (no SMTP host or site address): then nobody is asked to confirm.</summary>
    bool Enabled { get; }
    /// <summary>The path is relative to the site; the token travels in the fragment, so no server log receives it.</summary>
    Task SendAsync(string toEmail, string path, CancellationToken ct);
}

/// <summary>Remembers the last send per account, so the button cannot flood a mailbox. One instance per API process.</summary>
public sealed class ResendThrottle
{
    public static readonly TimeSpan Wait = TimeSpan.FromSeconds(60);
    private readonly ConcurrentDictionary<int, DateTimeOffset> last = new();

    public bool TryTake(int userId, DateTimeOffset now)
    {
        var allowed = true;
        last.AddOrUpdate(userId, now, (_, before) =>
        {
            allowed = now - before >= Wait;
            return allowed ? now : before;
        });
        return allowed;
    }
}

/// <summary>
/// FEAT-05. The link is stateless: account id, expiry and a keyed hash over both and the address, so it dies with the address and needs no
/// table. Using it twice is harmless. An unconfirmed account can sign in and browse, but cannot apply or publish.
/// </summary>
public sealed class EmailVerificationService(IEmailVerificationRepository accounts, IVerificationMailer mailer, IHasher hasher, ResendThrottle throttle, TimeProvider clock)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(24);
    private const string Purpose = "email-verification";
    private static readonly Error BadLink = new(ErrorKind.Validation, "auth.verification_invalid", "Liên kết xác nhận không đúng hoặc đã hết hạn.");

    /// <summary>Call after a successful sign-up.</summary>
    public async Task StartAsync(string email, CancellationToken ct)
    {
        if (!mailer.Enabled || await accounts.FindByEmailAsync(email, ct) is not { } account) return;
        await accounts.RequireAsync(account.UserId, ct);
        throttle.TryTake(account.UserId, clock.GetUtcNow());
        await Send(account, ct);
    }

    public async Task<bool> IsRequiredAsync(int userId, CancellationToken ct) =>
        mailer.Enabled && await accounts.FindAsync(userId, ct) is { Required: true };

    public async Task<Error?> ResendAsync(int userId, CancellationToken ct)
    {
        if (!mailer.Enabled || await accounts.FindAsync(userId, ct) is not { Required: true } account) return null;
        if (!throttle.TryTake(userId, clock.GetUtcNow()))
            return new(ErrorKind.Conflict, "auth.verification_wait", "Vừa gửi email rồi. Hãy đợi một phút rồi thử lại.");
        await Send(account, ct);
        return null;
    }

    public async Task<Error?> ConfirmAsync(string? token, CancellationToken ct)
    {
        var parts = (token ?? "").Split('.');
        if (parts.Length != 3 || !int.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var userId) ||
            !long.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var expires) ||
            expires < clock.GetUtcNow().ToUnixTimeSeconds() || await accounts.FindAsync(userId, ct) is not { } account)
            return BadLink;
        var expected = Sign(account, expires);
        if (!CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(parts[2]))) return BadLink;
        if (account.Required) await accounts.MarkVerifiedAsync(userId, clock.GetUtcNow().UtcDateTime, ct);
        return null;
    }

    private string Sign(VerificationAccount account, long expires) =>
        hasher.Hash(Purpose, FormattableString.Invariant($"{account.UserId}|{account.Email.ToLowerInvariant()}|{expires}"));

    private async Task Send(VerificationAccount account, CancellationToken ct)
    {
        var expires = (clock.GetUtcNow() + Lifetime).ToUnixTimeSeconds();
        var token = FormattableString.Invariant($"{account.UserId}.{expires}.{Sign(account, expires)}");
        await mailer.SendAsync(account.Email, "/verify-email#" + Uri.EscapeDataString(token), ct);
    }
}
