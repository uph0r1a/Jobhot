namespace JobHot.Api.ErrorTracking;

/// <summary>
/// Error tracking (DEP-22). Off while <see cref="Dsn"/> is empty: nothing is built, queued or sent. The DSN of a Sentry or GlitchTip project goes in the
/// environment file like any other secret (<c>ErrorTracking__Dsn</c>, or <c>ErrorTracking__Dsn_FILE</c>); docs/error-tracking.md.
/// </summary>
public sealed class ErrorTrackingOptions
{
    public const string Section = "ErrorTracking";

    /// <summary>The project's DSN, <c>https://&lt;public key&gt;@&lt;host&gt;/&lt;project id&gt;</c>. Empty: error tracking is off. Never logged.</summary>
    public string Dsn { get; init; } = "";

    /// <summary>The release the events belong to (the image tag: deploy/docker-compose.yml sets it from <c>JOBHOT_TAG</c>). It is what "first seen in release X" is built on.</summary>
    public string Release { get; init; } = "";

    /// <summary>At most this many events leave the API per minute (a storm of one error must not use up the tracker's quota or the server's bandwidth). The rest are counted and dropped.</summary>
    public int MaxEventsPerMinute { get; init; } = 30;

    /// <summary>Of those, at most this many per minute come from browsers (<c>POST /api/v1/client-errors</c> is anonymous, so anyone can send to it).</summary>
    public int MaxClientEventsPerMinute { get; init; } = 10;
}
