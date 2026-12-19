using System.Net;
using System.Threading.RateLimiting;
using JobHot.Api.Infrastructure;
using Microsoft.AspNetCore.Http;

namespace JobHot.Api.Tests;

/// <summary>API-04 / SEC-06: which requests count against which limit, and that the limits bite. The same assertions were run against a
/// real Kestrel host (over HTTP) when the limiter was written; these keep them in the solution.</summary>
public class RateLimitingTests
{
    private static HttpContext Context(string path, string query = "", string ip = "10.0.0.1")
    {
        var context = new DefaultHttpContext();
        context.Request.Method = HttpMethods.Get;
        context.Request.Path = path;
        context.Request.QueryString = new QueryString(query);
        context.Connection.RemoteIpAddress = IPAddress.Parse(ip);
        return context;
    }

    private static RateLimitOptions Options(int auth = 3, int otp = 4, int register = 2, int contact = 2, int rating = 2, int search = 5, int general = 6) => new()
    {
        AuthPermitsPerMinute = auth,
        OtpPermitsPerHour = otp,
        RegisterPermitsPerHour = register,
        ContactPermitsPerHour = contact,
        RatingPermitsPerHour = rating,
        SearchPermitsPerMinute = search,
        GeneralPermitsPerMinute = general,
    };

    private static int Granted(PartitionedRateLimiter<HttpContext> limiter, int attempts, string path, string query = "", string ip = "10.0.0.1")
    {
        var granted = 0;
        for (var i = 0; i < attempts; i++)
        {
            using var lease = limiter.AttemptAcquire(Context(path, query, ip));
            if (lease.IsAcquired) granted++;
        }

        return granted;
    }

    [Theory]
    [InlineData("/api/v1/auth/login", "", RequestClass.Auth)]
    [InlineData("/API/V1/AUTH/LOGIN", "", RequestClass.Auth)]
    [InlineData("/api/v1/auth/register", "", RequestClass.Register)]
    [InlineData("/api/v1/auth/password-reset", "", RequestClass.Otp)]
    [InlineData("/api/v1/auth/password-reset/verify", "", RequestClass.Otp)]
    [InlineData("/api/v1/auth/password-reset/confirm", "", RequestClass.Otp)]
    [InlineData("/api/v1/contact", "", RequestClass.Contact)]
    [InlineData("/api/v1/ratings", "", RequestClass.Rating)]
    [InlineData("/api/v1/jobs", "?keyword=react", RequestClass.Search)]
    [InlineData("/api/v1/jobs", "", RequestClass.Search)]
    [InlineData("/api/v1/jobs/12", "", RequestClass.General)]
    [InlineData("/api/v1/categories", "", RequestClass.General)]
    [InlineData("/api/v1/employer/jobs", "", RequestClass.General)]
    [InlineData("/index.php", "?action=login", RequestClass.Auth)]
    [InlineData("/index.php", "?action=register", RequestClass.Register)]
    [InlineData("/index.php", "?action=forgot-password", RequestClass.Otp)]
    [InlineData("/index.php", "?action=verify-otp", RequestClass.Otp)]
    [InlineData("/index.php", "?action=reset-password", RequestClass.Otp)]
    [InlineData("/index.php", "?action=contact", RequestClass.Contact)]
    [InlineData("/index.php", "?action=submit-rating", RequestClass.Rating)]
    [InlineData("/index.php", "?action=get-jobs", RequestClass.Search)]
    [InlineData("/index.php", "?action=get-job&id=3", RequestClass.General)]
    [InlineData("/index.php", "?action=admin-get-jobs", RequestClass.General)]
    [InlineData("/index.php", "", RequestClass.General)]
    [InlineData("/health/live", "", RequestClass.General)]
    [InlineData("/api/v1/client-errors", "", RequestClass.ClientError)]
    public void Requests_are_classified(string path, string query, RequestClass expected) =>
        Assert.Equal(expected, RateLimiting.Classify(Context(path, query).Request));

    [Fact]
    public void Sign_in_is_limited_per_minute_and_per_address()
    {
        var limiter = RateLimiting.CreateLimiter(_ => Options());
        Assert.Equal(3, Granted(limiter, 10, "/api/v1/auth/login"));
        Assert.Equal(3, Granted(limiter, 10, "/api/v1/auth/login", ip: "10.0.0.2"));
    }

    [Fact]
    public void Sign_in_sign_up_and_password_reset_share_the_per_minute_bucket()
    {
        var limiter = RateLimiting.CreateLimiter(_ => Options());
        Assert.Equal(3, Granted(limiter, 10, "/api/v1/auth/login"));
        Assert.Equal(0, Granted(limiter, 5, "/api/v1/auth/register"));
        Assert.Equal(0, Granted(limiter, 5, "/api/v1/auth/password-reset"));
    }

    [Fact]
    public void Password_reset_steps_share_an_hourly_cap_that_leaves_sign_in_alone()
    {
        var limiter = RateLimiting.CreateLimiter(_ => Options(auth: 1000));
        var granted = Granted(limiter, 2, "/api/v1/auth/password-reset") + Granted(limiter, 2, "/index.php", "?action=verify-otp");
        Assert.Equal(4, granted);
        Assert.Equal(0, Granted(limiter, 5, "/api/v1/auth/password-reset/confirm"));
        Assert.Equal(5, Granted(limiter, 5, "/api/v1/auth/login"));
    }

    [Fact]
    public void Sign_up_has_an_hourly_cap_shared_with_the_legacy_route()
    {
        var limiter = RateLimiting.CreateLimiter(_ => Options(auth: 1000));
        Assert.Equal(2, Granted(limiter, 5, "/api/v1/auth/register"));
        Assert.Equal(0, Granted(limiter, 3, "/index.php", "?action=register"));
    }

    [Fact]
    public void Search_has_its_own_per_minute_bucket_shared_with_the_legacy_route()
    {
        var limiter = RateLimiting.CreateLimiter(_ => Options());
        Assert.Equal(5, Granted(limiter, 20, "/api/v1/jobs", "?keyword=a"));
        Assert.Equal(6, Granted(limiter, 20, "/api/v1/jobs/1"));
        Assert.Equal(0, Granted(limiter, 3, "/index.php", "?action=get-jobs"));
    }

    [Fact]
    public void Contact_and_rating_are_limited_per_hour_only()
    {
        var limiter = RateLimiting.CreateLimiter(_ => Options());
        Assert.Equal(2, Granted(limiter, 6, "/api/v1/contact"));
        Assert.Equal(2, Granted(limiter, 6, "/api/v1/ratings"));
    }

    [Fact]
    public void A_refused_request_says_when_to_retry()
    {
        var limiter = RateLimiting.CreateLimiter(_ => Options());
        Granted(limiter, 2, "/api/v1/contact");
        using var lease = limiter.AttemptAcquire(Context("/api/v1/contact"));
        Assert.False(lease.IsAcquired);
        Assert.True(lease.TryGetMetadata(MetadataName.RetryAfter, out var after));
        Assert.True(after.TotalSeconds > 0);
    }

    [Fact]
    public void Settings_are_read_on_every_request() =>
        Assert.Equal(9, Granted(RateLimiting.CreateLimiter(_ => Options(search: 9)), 20, "/api/v1/jobs"));
}
