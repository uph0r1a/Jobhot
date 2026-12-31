namespace JobHot.Api.Infrastructure;

public sealed class AuthOptions
{
    public const string Section = "Auth";

    /// <summary>
    /// Interim lifetime: the front end has no refresh flow yet, so tokens last a working day instead of the 15 minutes
    /// SEC-09 asks for. Shorten it when refresh tokens land.
    /// </summary>
    public int AccessTokenMinutes { get; init; } = 480;

    /// <summary>FEAT-18: administrators must use two-step sign-in. Cannot be switched off in Production.</summary>
    public bool RequireAdminTwoFactor { get; init; } = true;
}

public sealed class RateLimitOptions
{
    public const string Section = "RateLimiting";

    public int AuthPermitsPerMinute { get; init; } = 10;

    public int GeneralPermitsPerMinute { get; init; } = 300;

    /// <summary>Contact form submissions per IP per hour (anonymous endpoint, so it is the main spam vector).</summary>
    public int ContactPermitsPerHour { get; init; } = 5;

    public int RatingPermitsPerHour { get; init; } = 10;

    /// <summary>E-mails to candidates, per IP (FEAT-02).</summary>
    public int CandidateMailPermitsPerHour { get; init; } = 30;

    /// <summary>Job search / listing requests per IP per minute (the one anonymous endpoint that runs a LIKE query over the whole table).</summary>
    public int SearchPermitsPerMinute { get; init; } = 120;

    /// <summary>Password-reset requests, code checks and resets per IP per hour. A request sends an e-mail, so this also caps e-mail bombing; the per-code attempt limit and the per-address cool-down live in PasswordResetService.</summary>
    public int OtpPermitsPerHour { get; init; } = 20;

    /// <summary>New accounts per IP per hour (each one queues a welcome e-mail). Sized so a classroom behind one address can still sign up.</summary>
    public int RegisterPermitsPerHour { get; init; } = 30;

    /// <summary>Browser error reports per IP per hour (anonymous endpoint, DEP-22). A page that fails in a loop stops reporting after this; the total per minute is capped separately (ErrorTracking:MaxClientEventsPerMinute).</summary>
    public int ClientErrorPermitsPerHour { get; init; } = 60;
}
