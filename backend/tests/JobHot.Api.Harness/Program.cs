// TEST HARNESS ONLY - never deploy. This is src/JobHot.Api/Program.cs with `AddInfrastructure(...)` replaced by in-memory
// repositories (Fakes.cs) and a few /__test/* hooks. Keep the two in step when the real Program.cs changes.
using System.Text.Encodings.Web;
using JobHot.Api.Endpoints;
using JobHot.Api.ErrorTracking;
using JobHot.Api.Infrastructure;
using JobHot.Application.Abstractions;
using JobHot.Application.Admin;
using JobHot.Application.Auth;
using JobHot.Application.Categories;
using JobHot.Application.Employer;
using JobHot.Application.Feedback;
using JobHot.Application.Files;
using JobHot.Application.Jobs;
using JobHot.Application.Maintenance;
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
builder.Services.ConfigureHttpJsonOptions(options => options.SerializerOptions.Converters.Add(new JobHot.Api.Infrastructure.UtcDateTimeConverter()));

// Application services (the composition root lives here so the Application project stays framework-free).
builder.Services.AddSingleton<StatsCache>(); // NEW-108
builder.Services.AddSingleton<SearchIndex>(); // NEW-238
builder.Services.AddScoped<JobQueryService>();
builder.Services.AddScoped<JobHot.Application.Seo.SeoService>();
builder.Services.AddScoped<JobHot.Application.Admin.AdminBootstrapService>();
builder.Services.AddScoped<JobHot.Application.Admin.AdminAccountService>();
builder.Services.AddMemoryCache();
builder.Services.AddScoped<CategoryQueryService>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<AccountAccessService>();
builder.Services.AddScoped<SeekerService>();
builder.Services.AddScoped<JobHot.Application.Account.AccountService>();
builder.Services.AddSingleton<JobHot.Application.Account.IAccountRepository, FakeAccounts>();
builder.Services.AddScoped<EmployerService>();
builder.Services.AddScoped<FeedbackService>();
builder.Services.AddSingleton<JobHot.Application.Auth.IConsentRepository, FakeConsents>();
builder.Services.AddScoped<JobHot.Application.Auth.ConsentService>();
builder.Services.AddScoped<JobHot.Application.Billing.BillingService>();
builder.Services.AddScoped<JobHot.Application.Alerts.SavedSearchService>();
builder.Services.AddSingleton(new JobHot.Application.Push.PushOptions(null, null, null));
builder.Services.AddSingleton<JobHot.Application.Push.IPushRepository, FakePush>();
builder.Services.AddScoped<JobHot.Application.Push.PushService>();
builder.Services.AddScoped<AdminService>();
builder.Services.AddScoped<MaintenanceService>(); // FEAT-13
builder.Services.AddScoped<TwoFactorService>(); // FEAT-18
builder.Services.AddScoped<ExternalSignInService>();
builder.Services.AddSingleton<ISecretProtector, TwoFactorSecrets>();
builder.Services.AddSingleton(configuration.GetSection(GoogleOptions.Section).Get<GoogleOptions>() ?? new GoogleOptions());
builder.Services.AddSingleton<GoogleSignIn>();
builder.Services.AddSingleton<OAuthProviders>();
builder.Services.AddScoped<PasswordResetService>();
builder.Services.AddScoped<FileStore>();
builder.Services.AddScoped<AccountFileService>();
builder.Services.AddScoped<AvatarService>();
builder.Services.AddScoped<LanguagePreferenceService>();
builder.Services.AddScoped<CompanyLogoService>();
builder.Services.AddSingleton<ISecretGenerator, CryptoSecretGenerator>();
builder.Services.AddSingleton<PasswordTimingDecoy>();
builder.Services.AddFakes();
builder.Services.AddJobHotErrorTracking(configuration); // as Program.cs: without it /client-errors answers 500 and is described as taking an IErrorReporter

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

// NEW-128: the real operator command on the seeded in-memory store, so run-e2e.sh can drive it from a shell.
if (JobHot.Api.Cli.AdminCommand.IsRequested(args))
{
    Environment.ExitCode = await JobHot.Api.Cli.AdminCommand.RunAsync(app.Services, args, Console.Out, Console.Error, CancellationToken.None);
    return;
}

app.UseJobHotForwardedHeaders();

app.UseJobHotExceptionHandler();
app.UseJobHotStatusCodePages(); // as Program.cs: replies nobody else gave a body (401, 404, 405, 415)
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
app.MapSeo(); // FEAT-34: crawler pages and sitemaps
app.MapJobHotOpenApi(configuration, app.Environment); // MIG-02 (the real Program.cs does the same)

app.MapPost("/__test/forget-consent", (string email, Store s) => { lock (s.Gate) s.NoConsent.Add(s.Users.First(u => u.Email == email).Id); return Results.NoContent(); });
app.MapPost("/__test/applicant", (Store s, int jobId, int userId) => { lock (s.Gate) { var id = s.Applications.Max(a => a.Id) + 1; s.Applications.Add((id, jobId, userId)); return id; } });
app.MapGet("/__test/codes", (Store s) => { lock (s.Gate) return s.SentCodes.Select(c => new { c.To, c.Code }).ToList(); });
// FEAT-15: the digest runs as a command in production; here it runs into a list, and a job can appear between two runs.
app.MapPost("/__test/job-alerts", async (JobHot.Application.Alerts.SavedSearchService service, CancellationToken ct) =>
{
    var mailer = new CollectingMailer();
    await service.SendDigestsAsync(mailer, _ => { }, ct);
    return mailer.Mails;
});
app.MapPost("/__test/job", (Store s, string title, string level, long? salary, DateOnly? deadline, int? employerId) => { lock (s.Gate) { var id = ++s.NextJobId; s.Jobs.Add(new FakeJob { Id = id, EmployerId = employerId ?? 2, CategoryId = 1, Title = title, Company = "ACME", Level = level, SalaryMin = salary, SalaryMax = salary, Deadline = deadline, Status = JobHot.Domain.JobStatus.Active }); return id; } });
// FEAT-13 / NEW-128: the operator commands, run as the real program would run them.
app.MapPost("/__test/cli", async (IServiceProvider services, string[] args, CancellationToken ct) =>
{
    var (output, error) = (new StringWriter(), new StringWriter());
    var code = JobHot.Api.Cli.MaintenanceCommand.IsRequested(args)
        ? await JobHot.Api.Cli.MaintenanceCommand.RunAsync(services, args, output, error, ct)
        : await JobHot.Api.Cli.AdminCommand.RunAsync(services, args, output, error, ct);
    return new { code, output = output.ToString(), error = error.ToString() };
});
app.MapGet("/__test/resets", (Store s) => { lock (s.Gate) return s.Resets.Select(r => new { r.Id, r.Email, r.Attempts, used = r.UsedAt != null, verified = r.VerifiedAt != null, r.OtpHash, r.ResetTokenHash }).ToList(); });
// Moves every stored reset timestamp into the past, standing in for waiting (cool-down, hourly cap, expiry).
app.MapGet("/__test/age", (Store s, int seconds) => { lock (s.Gate) foreach (var r in s.Resets) { r.CreatedAt = r.CreatedAt.AddSeconds(-seconds); r.OtpExpiresAt = r.OtpExpiresAt.AddSeconds(-seconds); if (r.ResetExpiresAt is { } e) r.ResetExpiresAt = e.AddSeconds(-seconds); } return "ok"; });
// Whether a setting has a value and how long it is, never the value itself (the *_FILE tests use it).
app.MapGet("/__test/config", (IConfiguration c, string key) => new { set = !string.IsNullOrEmpty(c[key]), length = (c[key] ?? "").Length });
app.MapGet("/__test/audit", (Store s) => { lock (s.Gate) return s.Audit.ToList(); });

app.Run();

// Exposed for WebApplicationFactory-based integration tests.
public partial class Program;

internal sealed class CollectingMailer : JobHot.Application.Alerts.IJobAlertMailer
{
    public List<object> Mails { get; } = [];

    public Task SendAsync(string toEmail, string toName, IReadOnlyList<JobHot.Application.Alerts.AlertSection> sections, CancellationToken ct)
    {
        Mails.Add(new { to = toEmail, sections = sections.Select(x => new { x.Label, jobs = x.Jobs.Select(j => j.Title).ToList(), x.UnsubscribePath }).ToList() });
        return Task.CompletedTask;
    }
}
