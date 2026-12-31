using System.Buffers.Text;
using System.Security.Cryptography;
using JobHot.Application.Common;

namespace JobHot.Application.Push;

/// <summary>NEW-225: a job seeker's browsers that asked for notifications.</summary>
public sealed class PushService(IPushRepository subscriptions, PushOptions options, TimeProvider clock)
{
    public const int MaxPerUser = 10;

    public string? PublicKey => options.Enabled ? options.PublicKey : null;

    public async Task<Result<Unit>> SaveAsync(int userId, string? sessionId, string? endpoint, string? p256dh, string? auth, CancellationToken ct)
    {
        if (!options.Enabled) return new Error(ErrorKind.Validation, "push.disabled", "Thông báo đẩy chưa được bật trên máy chủ.");
        if (sessionId is null || !IsPushService(endpoint) || !AreKeys(p256dh, auth))
            return new Error(ErrorKind.Validation, "push.invalid_subscription", "Trình duyệt này gửi thông tin đăng ký không hợp lệ.");

        await subscriptions.SaveAsync(userId, sessionId, new PushSubscription(endpoint!, p256dh!, auth!), clock.GetUtcNow().UtcDateTime, MaxPerUser, ct);
        return Result<Unit>.Success(default);
    }

    public async Task<bool> CheckAsync(int userId, string? sessionId, string? endpoint, CancellationToken ct) =>
        options.Enabled && sessionId is not null && endpoint is not null && await subscriptions.RebindAsync(userId, sessionId, endpoint, ct);

    public Task DeleteAsync(int userId, string? endpoint, CancellationToken ct) =>
        endpoint is null ? Task.CompletedTask : subscriptions.DeleteAsync(userId, endpoint, ct);

    public Task EndSessionAsync(int userId, string sessionId, CancellationToken ct) => subscriptions.DeleteSessionAsync(userId, sessionId, ct);

    /// <summary>
    /// The server posts to this address, so only the browsers' own push services are accepted: otherwise any signed-in user could make the API
    /// call an address of their choosing (SSRF).
    /// </summary>
    public static bool IsPushService(string? endpoint) =>
        endpoint is { Length: <= 1000 }
        && Uri.TryCreate(endpoint, UriKind.Absolute, out var uri)
        && uri.Scheme == Uri.UriSchemeHttps && uri.IsDefaultPort && uri.UserInfo.Length == 0
        && (uri.Host == "fcm.googleapis.com"
            || uri.Host.EndsWith(".push.services.mozilla.com", StringComparison.Ordinal)
            || uri.Host.EndsWith(".push.apple.com", StringComparison.Ordinal)
            || uri.Host.EndsWith(".notify.windows.com", StringComparison.Ordinal));

    private static bool AreKeys(string? p256dh, string? auth)
    {
        if (p256dh is not { Length: <= 100 } || auth is not { Length: <= 40 }) return false;
        try
        {
            using var key = ECDiffieHellman.Create(WebPush.Parameters(Base64Url.DecodeFromChars(p256dh)));
            return Base64Url.DecodeFromChars(auth).Length == 16;
        }
        catch (Exception e) when (e is FormatException or CryptographicException)
        {
            return false;
        }
    }
}
