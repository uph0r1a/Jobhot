using System.Threading.RateLimiting;
using Microsoft.Extensions.Options;

namespace JobHot.Api.Infrastructure;

/// <summary>What a request is limited as. The classes map to <see cref="RateLimitOptions"/> (API-04, SEC-06).</summary>
public enum RequestClass
{
    /// <summary>Everything else: generous, only there to stop a runaway client.</summary>
    General,

    /// <summary>Sign-in.</summary>
    Auth,

    /// <summary>Password reset: ask for a code, check it, set the new password.</summary>
    Otp,

    /// <summary>Sign-up.</summary>
    Register,

    /// <summary>The anonymous contact form.</summary>
    Contact,

    /// <summary>The anonymous site rating.</summary>
    Rating,

    /// <summary>Public job search / listing.</summary>
    Search,

    /// <summary>The anonymous browser error report (DEP-22).</summary>
    ClientError,
}

public static class RateLimiting
{
    private static readonly string[] OtpActions = ["forgot-password", "verify-otp", "reset-password"];

    public static RequestClass Classify(HttpRequest request)
    {
        var path = request.Path.Value ?? string.Empty;
        if (path.StartsWith("/api/v1/auth/password-reset", StringComparison.OrdinalIgnoreCase)) return RequestClass.Otp;
        if (path.Equals("/api/v1/auth/register", StringComparison.OrdinalIgnoreCase)) return RequestClass.Register;
        if (path.StartsWith("/api/v1/auth/", StringComparison.OrdinalIgnoreCase)) return RequestClass.Auth;
        if (path.Equals("/api/v1/contact", StringComparison.OrdinalIgnoreCase)) return RequestClass.Contact;
        if (path.Equals("/api/v1/ratings", StringComparison.OrdinalIgnoreCase)) return RequestClass.Rating;
        if (path.Equals("/api/v1/jobs", StringComparison.OrdinalIgnoreCase)) return RequestClass.Search;
        if (path.Equals("/api/v1/client-errors", StringComparison.OrdinalIgnoreCase)) return RequestClass.ClientError;

        if (!path.Equals("/index.php", StringComparison.OrdinalIgnoreCase)) return RequestClass.General;

        var action = request.Query["action"].ToString();
        if (OtpActions.Contains(action, StringComparer.Ordinal)) return RequestClass.Otp;
        return action switch
        {
            "login" => RequestClass.Auth,
            "register" => RequestClass.Register,
            "contact" => RequestClass.Contact,
            "submit-rating" => RequestClass.Rating,
            "get-jobs" => RequestClass.Search,
            _ => RequestClass.General,
        };
    }

    /// <summary>The per-minute window of a class, with the bucket it counts in. Sign-in, sign-up and the password-reset steps share one
    /// bucket (SEC-06), so a flood of one cannot be traded for another. Null: no per-minute limit.</summary>
    internal static (string Bucket, int Permits)? PerMinute(RequestClass kind, RateLimitOptions settings) => kind switch
    {
        RequestClass.Auth or RequestClass.Otp or RequestClass.Register => ("Auth", settings.AuthPermitsPerMinute),
        RequestClass.Search => ("Search", settings.SearchPermitsPerMinute),
        RequestClass.General => ("General", settings.GeneralPermitsPerMinute),
        _ => null,
    };

    /// <summary>The per-hour window of a class (a slower, longer-memory limit on top of the per-minute one). Null: none.</summary>
    internal static (string Bucket, int Permits)? PerHour(RequestClass kind, RateLimitOptions settings) => kind switch
    {
        RequestClass.Otp => ("Otp", settings.OtpPermitsPerHour),
        RequestClass.Register => ("Register", settings.RegisterPermitsPerHour),
        RequestClass.Contact => ("Contact", settings.ContactPermitsPerHour),
        RequestClass.Rating => ("Rating", settings.RatingPermitsPerHour),
        RequestClass.ClientError => ("ClientError", settings.ClientErrorPermitsPerHour),
        _ => null,
    };

    /// <summary>
    /// Per-IP fixed windows, two of them chained: a per-minute one (sign-in / sign-up / password reset together, search, everything else)
    /// and a per-hour one (password reset, sign-up and the anonymous contact and rating forms). A request has to get a permit from both.
    /// Behind a reverse proxy, enable forwarded headers first or every client shares the proxy's address.
    /// </summary>
    public static PartitionedRateLimiter<HttpContext> CreateLimiter(Func<HttpContext, RateLimitOptions> settings)
    {
        static string Ip(HttpContext context) => context.Connection.RemoteIpAddress?.ToString() ?? "unknown";

        var perMinute = PartitionedRateLimiter.Create<HttpContext, string>(context =>
        {
            var window = PerMinute(Classify(context.Request), settings(context));
            if (window is null) return RateLimitPartition.GetNoLimiter("none");
            var (bucket, permits) = window.Value;
            return RateLimitPartition.GetFixedWindowLimiter(
                $"{bucket}:minute:{Ip(context)}",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = permits, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 });
        });

        var perHour = PartitionedRateLimiter.Create<HttpContext, string>(context =>
        {
            var window = PerHour(Classify(context.Request), settings(context));
            if (window is null) return RateLimitPartition.GetNoLimiter("none");
            var (bucket, permits) = window.Value;
            return RateLimitPartition.GetFixedWindowLimiter(
                $"{bucket}:hour:{Ip(context)}",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = permits, Window = TimeSpan.FromHours(1), QueueLimit = 0 });
        });

        return PartitionedRateLimiter.CreateChained(perMinute, perHour);
    }

    public static IServiceCollection AddJobHotRateLimiting(this IServiceCollection services) =>
        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.OnRejected = async (context, token) =>
            {
                if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                    context.HttpContext.Response.Headers.RetryAfter = ((int)retryAfter.TotalSeconds).ToString(System.Globalization.CultureInfo.InvariantCulture);

                await ExceptionHandling.WriteErrorAsync(context.HttpContext, StatusCodes.Status429TooManyRequests, "rate_limited", "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.", token);
            };

            options.GlobalLimiter = CreateLimiter(context => context.RequestServices.GetRequiredService<IOptions<RateLimitOptions>>().Value);
        });
}
