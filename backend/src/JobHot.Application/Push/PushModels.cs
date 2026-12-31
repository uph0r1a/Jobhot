using JobHot.Domain;

namespace JobHot.Application.Push;

/// <summary>What the browser's PushManager gives: where to send, and the two keys that only that browser can decrypt with.</summary>
public sealed record PushSubscription(string Endpoint, string P256dh, string Auth);

public sealed record PushRecipients(string JobTitle, IReadOnlyList<PushSubscription> Subscriptions, string? Language = null);

/// <summary>VAPID keys (configuration section <c>Push</c>, base64url). With none set, push is off.</summary>
public sealed record PushOptions(string? PublicKey, string? PrivateKey, string? Subject)
{
    public bool Enabled => !string.IsNullOrWhiteSpace(PublicKey) && !string.IsNullOrWhiteSpace(PrivateKey) && !string.IsNullOrWhiteSpace(Subject);
}

public interface IPushNotifier
{
    /// <summary>Queues a notification; never waits for a push service.</summary>
    void ApplicationStatusChanged(int applicationId, ApplicationStatus status);
}

public interface IPushRepository
{
    /// <summary>One row per endpoint (the newest owner wins); keeps the user's newest <paramref name="keep"/>.</summary>
    Task SaveAsync(int userId, string sessionId, PushSubscription subscription, DateTime now, int keep, CancellationToken ct);

    /// <summary>Moves the user's own subscription to this session. False when the endpoint is not theirs.</summary>
    Task<bool> RebindAsync(int userId, string sessionId, string endpoint, CancellationToken ct);

    Task DeleteAsync(int userId, string endpoint, CancellationToken ct);
    Task DeleteSessionAsync(int userId, string sessionId, CancellationToken ct);

    /// <summary>The push service says the subscription no longer exists.</summary>
    Task DeleteEndpointAsync(string endpoint, CancellationToken ct);

    /// <summary>The applicant's subscriptions whose sign-in session is still live. Null when there is nobody to tell.</summary>
    Task<PushRecipients?> RecipientsAsync(int applicationId, DateTime now, CancellationToken ct);
}
