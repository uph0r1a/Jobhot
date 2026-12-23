// TEST HARNESS ONLY - never deploy. This is src/JobHot.Api/Program.cs with `AddInfrastructure(...)` replaced by in-memory
// repositories (Fakes.cs) and a few /__test/* hooks. Keep the two in step when the real Program.cs changes.
using System.Text.Encodings.Web;
using JobHot.Api.Endpoints;
using JobHot.Api.Infrastructure;
using JobHot.Application.Abstractions;
using JobHot.Application.Admin;
using JobHot.Application.Auth;
using JobHot.Application.Categories;
using JobHot.Application.Employer;
using JobHot.Application.Feedback;
using JobHot.Application.Files;
using JobHot.Application.Jobs;
using JobHot.Application.Seeker;
using JobHot.Harness;
using Microsoft.AspNetCore.DataProtection;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
    options.Limits.MaxRequestBodySize = 1024 * 1024; // endpoints that carry inline avatars / CVs raise it individually (SEC-12)
});

var configuration = builder.Configuration;

configuration.AddFileSecrets();
// The harness has no database and no mail transport, so the real start-up checks are off unless the configuration tests switch them on
// (Harness__EnforceStartupConfig=true, backend/tests/run-e2e.sh); with them on it runs the same code as Program.cs.
if (configuration.GetValue<bool>("Harness:EnforceStartupConfig")) StartupConfiguration.EnsureValid(configuration, builder.Environment, StartupChecks.Server);

builder.Services.Configure<AuthOptions>(configuration.GetSection(AuthOptions.Section));
builder.Services.Configure<RateLimitOptions>(configuration.GetSection(RateLimitOptions.Section));
builder.Services.ConfigureHttpJsonOptions(options => options.SerializerOptions.Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping);

// Application services (the composition root lives here so the Application project stays framework-free).
builder.Services.AddScoped<JobQueryService>();
builder.Services.AddScoped<CategoryQueryService>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<AccountAccessService>();
builder.Services.AddScoped<SeekerService>();
builder.Services.AddScoped<EmployerService>();
builder.Services.AddScoped<FeedbackService>();
builder.Services.AddScoped<JobHot.Application.Billing.BillingService>();
builder.Services.AddScoped<AdminService>();
builder.Services.AddScoped<PasswordResetService>();
builder.Services.AddScoped<FileStore>();
builder.Services.AddScoped<AvatarService>();
builder.Services.AddSingleton<ISecretGenerator, CryptoSecretGenerator>();
builder.Services.AddSingleton<PasswordTimingDecoy>();
builder.Services.AddFakes();

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<AccessTokenIssuer>();

var dataProtection = builder.Services.AddDataProtection().SetApplicationName("JobHot");
if (configuration["DataProtection:KeysPath"] is { Length: > 0 } keysPath)
{
    // Persist the key ring so issued tokens survive restarts and are shared by every instance behind a load balancer.
    dataProtection.PersistKeysToFileSystem(new DirectoryInfo(keysPath));
}

// Bearer header for scripts and tests; the browser front end uses the HttpOnly session cookie instead (SEC-10, SessionCookie.cs).
builder.Services.AddJobHotAuthentication();

// Roles are checked per endpoint with RequireRole(...), which asks the database — see CurrentUser.cs.
builder.Services.AddAuthorization();

// CORS (only for a UI on a different origin, VER-02) and forwarded headers (NEW-133 / NEW-135) validate their settings here, so a typo stops the start-up.
builder.Services.AddJobHotCors(configuration, builder.Environment);

builder.Services.AddJobHotRateLimiting();
builder.Services.AddProblemDetails();

builder.Services.AddJobHotForwardedHeaders(configuration);

var app = builder.Build();

app.UseJobHotForwardedHeaders();

app.UseJobHotExceptionHandler();
if (!app.Environment.IsDevelopment()) app.UseHsts();
app.UseApiSecurityHeaders();
app.UseJobHotCors();
app.UseJobHotCsrfGuard();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapHealthChecks("/health/live", new() { Predicate = _ => false });
app.MapHealthChecks("/health/ready", new() { Predicate = check => check.Tags.Contains("ready") });
app.MapV1();
app.MapJobHotOpenApi(configuration, app.Environment); // MIG-02 (the real Program.cs does the same)

app.MapGet("/__test/codes", (Store s) => { lock (s.Gate) return s.SentCodes.Select(c => new { c.To, c.Code }).ToList(); });
app.MapGet("/__test/resets", (Store s) => { lock (s.Gate) return s.Resets.Select(r => new { r.Id, r.Email, r.Attempts, used = r.UsedAt != null, verified = r.VerifiedAt != null, r.OtpHash, r.ResetTokenHash }).ToList(); });
// Moves every stored reset timestamp into the past, standing in for waiting (cool-down, hourly cap, expiry).
app.MapGet("/__test/age", (Store s, int seconds) => { lock (s.Gate) foreach (var r in s.Resets) { r.CreatedAt = r.CreatedAt.AddSeconds(-seconds); r.OtpExpiresAt = r.OtpExpiresAt.AddSeconds(-seconds); if (r.ResetExpiresAt is { } e) r.ResetExpiresAt = e.AddSeconds(-seconds); } return "ok"; });
// Whether a setting has a value and how long it is, never the value itself (the *_FILE tests use it).
app.MapGet("/__test/config", (IConfiguration c, string key) => new { set = !string.IsNullOrEmpty(c[key]), length = (c[key] ?? "").Length });
app.MapGet("/__test/audit", (Store s) => { lock (s.Gate) return s.Audit.ToList(); });

app.Run();

// Exposed for WebApplicationFactory-based integration tests.
public partial class Program;
