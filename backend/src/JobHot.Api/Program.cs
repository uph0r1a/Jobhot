using System.Text.Encodings.Web;
using JobHot.Api.Cli;
using JobHot.Api.Endpoints;
using JobHot.Api.ErrorTracking;
using JobHot.Api.Infrastructure;
using JobHot.Application.Abstractions;
using JobHot.Application.Admin;
using JobHot.Application.Auth;
using JobHot.Application.Billing;
using JobHot.Application.Categories;
using JobHot.Application.Employer;
using JobHot.Application.Feedback;
using JobHot.Application.Files;
using JobHot.Application.Jobs;
using JobHot.Application.Maintenance;
using JobHot.Application.Seeker;
using JobHot.Infrastructure;
using Microsoft.AspNetCore.DataProtection;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
    options.Limits.MaxRequestBodySize = 1024 * 1024; // the upload routes raise it individually (Infrastructure/Uploads.cs)
});

var configuration = builder.Configuration;

// `Section__Key_FILE=/run/secrets/x` reads a secret from a file (Docker / Compose secrets), then the API refuses to start outside Development
// on a missing or placeholder required value (DEP-05). The operator commands need only the database and the hash key.
configuration.AddFileSecrets();
StartupConfiguration.EnsureValid(configuration, builder.Environment, AdminCommand.IsRequested(args) || JobAlertsCommand.IsRequested(args) || MaintenanceCommand.IsRequested(args) ? StartupChecks.Operator : StartupChecks.Server);

builder.Services.Configure<AuthOptions>(configuration.GetSection(AuthOptions.Section));
builder.Services.Configure<RateLimitOptions>(configuration.GetSection(RateLimitOptions.Section));
builder.Services.ConfigureHttpJsonOptions(options => options.SerializerOptions.Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping);
builder.Services.ConfigureHttpJsonOptions(options => options.SerializerOptions.Converters.Add(new JobHot.Api.Infrastructure.UtcDateTimeConverter()));

// Application services (the composition root lives here so the Application project stays framework-free).
builder.Services.AddSingleton<StatsCache>(); // NEW-108
builder.Services.AddSingleton<SearchIndex>(); // NEW-238
builder.Services.AddScoped<JobQueryService>();
builder.Services.AddScoped<JobHot.Application.Seo.SeoService>();
builder.Services.AddMemoryCache();
builder.Services.AddScoped<CategoryQueryService>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<AccountAccessService>();
builder.Services.AddScoped<SeekerService>();
builder.Services.AddScoped<EmployerService>();
builder.Services.AddScoped<FeedbackService>();
builder.Services.AddScoped<BillingService>();
builder.Services.AddScoped<JobHot.Application.Account.AccountService>();
builder.Services.AddScoped<JobHot.Application.Alerts.SavedSearchService>();
builder.Services.AddScoped<AdminService>();
builder.Services.AddScoped<AdminBootstrapService>();
builder.Services.AddScoped<AdminAccountService>();
builder.Services.AddScoped<MaintenanceService>(); // FEAT-13
builder.Services.AddScoped<JobHot.Application.Seekers.SeekerSearchService>(); // FEAT-14
builder.Services.AddScoped<JobHot.Application.Reminders.ReminderService>(); // NEW-125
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
builder.Services.AddInfrastructure(configuration, builder.Environment);

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddJobHotErrorTracking(configuration); // DEP-22: off while ErrorTracking:Dsn is empty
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

// Operator commands (GO-06): `dotnet JobHot.Api.dll admin create --email …` runs instead of the web server and exits.
if (JobAlertsCommand.IsRequested(args))
{
    Environment.ExitCode = await JobAlertsCommand.RunAsync(app.Services, args, Console.Out, Console.Error, CancellationToken.None);
    return;
}

if (MaintenanceCommand.IsRequested(args))
{
    Environment.ExitCode = await MaintenanceCommand.RunAsync(app.Services, args, Console.Out, Console.Error, CancellationToken.None);
    return;
}

if (AdminCommand.IsRequested(args))
{
    Environment.ExitCode = await AdminCommand.RunAsync(app.Services, args, Console.Out, Console.Error, CancellationToken.None);
    return;
}

app.UseJobHotForwardedHeaders();

app.UseJobHotExceptionHandler();
app.UseJobHotStatusCodePages();
if (!app.Environment.IsDevelopment()) app.UseHsts();
app.UseApiSecurityHeaders();
app.UseJobHotCors();
app.UseJobHotCsrfGuard();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.UseNfcInput(); // NEW-124: after routing, so each route's body limit already applies

app.MapHealthChecks("/health/live", new() { Predicate = _ => false });
app.MapHealthChecks("/health/ready", new() { Predicate = check => check.Tags.Contains("ready") });
app.MapV1();
app.MapSeo(); // FEAT-34: crawler pages and sitemaps
app.MapJobHotOpenApi(configuration, app.Environment); // MIG-02: /openapi/v1.json, only when OpenApi:Enabled (Development by default)

app.Run();

// Exposed for WebApplicationFactory-based integration tests.
public partial class Program;
