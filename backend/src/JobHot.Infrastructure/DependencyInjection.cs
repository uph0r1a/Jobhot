using System.Security.Cryptography;
using JobHot.Application.Abstractions;
using JobHot.Application.Admin;
using JobHot.Application.Auth;
using JobHot.Application.Maintenance;
using JobHot.Application.Billing;
using JobHot.Infrastructure.Billing;
using JobHot.Application.Files;
using JobHot.Application.Push;
using JobHot.Infrastructure.Push;
using JobHot.Infrastructure.Files;
using JobHot.Infrastructure.Email;
using JobHot.Infrastructure.Persistence;
using JobHot.Infrastructure.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using MySqlConnector;

namespace JobHot.Infrastructure;

public static class DependencyInjection
{
    public const string ConnectionStringName = "JobHot";

    /// <summary>Pinned instead of auto-detected so start-up never needs a live database. Override with <c>Database:ServerVersion</c>.</summary>
    private const string DefaultServerVersion = "10.11.0-mariadb";

    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration, IHostEnvironment environment)
    {
        var connectionString = configuration.GetConnectionString(ConnectionStringName);
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException(
                $"Connection string 'ConnectionStrings:{ConnectionStringName}' is not configured. " +
                "Set it with user-secrets or the ConnectionStrings__JobHot environment variable; never commit it.");
        }

        // utf8mb4 is forced so Vietnamese text can never be double-encoded (NEW-98).
        var builder = new MySqlConnectionStringBuilder(connectionString) { CharacterSet = "utf8mb4" };
        var serverVersion = ServerVersion.Parse(configuration["Database:ServerVersion"] ?? DefaultServerVersion);

        services.AddDbContextPool<JobHotDbContext>(options => options
            .UseMySql(builder.ConnectionString, serverVersion, mysql => mysql.EnableRetryOnFailure(maxRetryCount: 3))
            .UseQueryTrackingBehavior(QueryTrackingBehavior.TrackAll));

        services.TryAddSingleton(TimeProvider.System);
        services.AddScoped<IJobRepository, EfJobRepository>();
        services.AddScoped<ICategoryRepository, EfCategoryRepository>();
        services.AddScoped<IUserRepository, EfUserRepository>();
        services.AddScoped<ISavedJobRepository, EfSavedJobRepository>();
        services.AddScoped<JobHot.Application.Alerts.ISavedSearchRepository, EfSavedSearchRepository>();
        services.AddScoped<JobHot.Application.Companies.ICompanyRepository, EfCompanyRepository>();
        services.AddScoped<JobHot.Application.Companies.CompanyService>();
        services.AddSingleton<JobHot.Application.Alerts.IJobAlertMailer, JobAlertMailer>();
        services.AddScoped<IApplicationRepository, EfApplicationRepository>();
        services.AddScoped<IMessageRepository, EfMessageRepository>();
        services.AddScoped<IInterviewRepository, EfInterviewRepository>();
        services.AddScoped<JobHot.Application.Admin.IModerationRepository, EfModerationRepository>();
        services.AddScoped<JobHot.Application.Admin.ModerationService>();
        services.AddScoped<JobHot.Application.Auth.IEmailVerificationRepository, EfEmailVerificationRepository>();
        services.AddSingleton<JobHot.Application.Auth.IVerificationMailer, Email.VerificationMailer>();
        services.AddSingleton<JobHot.Application.Auth.ResendThrottle>();
        services.AddScoped<JobHot.Application.Auth.EmailVerificationService>();
        services.AddScoped<JobHot.Application.Auth.IConsentRepository, EfConsentRepository>(); // SEC-20
        services.AddScoped<JobHot.Application.Auth.ConsentService>();
        services.AddScoped<JobHot.Application.Jobs.IJobSearchRepository, EfJobSearchRepository>();
        services.AddScoped<JobHot.Application.Seeker.ISavedListRepository, EfSavedListRepository>();
        services.AddScoped<JobHot.Application.Seeker.SavedListService>();
        services.AddScoped<JobHot.Application.Interviews.InterviewService>();
        services.AddScoped<JobHot.Application.Notifications.INotificationRepository, EfNotificationRepository>();
        services.AddScoped<JobHot.Application.Notifications.NotificationService>();
        services.AddScoped<JobHot.Application.Notifications.INotifier>(provider => provider.GetRequiredService<JobHot.Application.Notifications.NotificationService>());
        services.AddScoped<IBillingRepository, EfBillingRepository>();
        services.Configure<BillingOptions>(configuration.GetSection(BillingOptions.Section));
        services.AddHttpClient<IPaymentGateway, StripeGateway>(client => client.Timeout = TimeSpan.FromSeconds(10));
        services.AddScoped<IEmployerRepository, EfEmployerRepository>();
        services.AddScoped<IFeedbackRepository, EfFeedbackRepository>();
        services.AddScoped<IAdminRepository, EfAdminRepository>();
        services.AddScoped<IPasswordResetRepository, EfPasswordResetRepository>();
        services.AddScoped<IAuditLog, EfAuditLog>();
        services.AddScoped<JobHot.Application.Account.IAccountRepository, EfAccountRepository>();
        services.AddScoped<IFileCatalog, EfFileCatalog>();

        // NEW-225: web push. Off without keys; wrong keys stop the start.
        var push = new PushOptions(configuration["Push:PublicKey"], configuration["Push:PrivateKey"], configuration["Push:Subject"]);
        if (push.Enabled) WebPush.Validate(push);
        services.AddSingleton(push);
        services.AddScoped<IPushRepository, EfPushRepository>();
        services.AddScoped<ITwoFactorRepository, EfTwoFactorRepository>(); // FEAT-18
        services.AddScoped<IExternalLoginRepository, EfExternalLoginRepository>();
        services.AddScoped<IMaintenanceRepository, EfMaintenanceRepository>(); // FEAT-13
        services.AddScoped<IAdminAccountRepository, EfAdminAccountRepository>(); // NEW-128
        services.AddScoped<PushService>();
        services.AddScoped<PushSender>();
        services.AddHttpClient(PushDispatcher.ClientName, client => client.Timeout = TimeSpan.FromSeconds(10))
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
        services.AddSingleton<PushDispatcher>();
        services.AddSingleton<IPushNotifier>(provider => provider.GetRequiredService<PushDispatcher>());
        services.AddHostedService(provider => provider.GetRequiredService<PushDispatcher>());

        // File bytes (CVs, avatars) live on disk, not in database rows. Production needs `Storage:Path` on a persistent volume.
        services.AddSingleton<IFileStorage>(new LocalDiskFileStorage(ResolveStoragePath(configuration, environment)));

        services.AddSingleton<IPasswordService, BCryptPasswordService>();
        services.AddSingleton<IHasher>(new HmacHasher(ResolveHashKey(configuration, environment)));

        // E-mail: requests only enqueue; a background worker delivers (SMTP when Email:Smtp:Host is set, otherwise a log line).
        services.Configure<SmtpOptions>(configuration.GetSection(SmtpOptions.Section));
        services.AddSingleton<EmailQueue>();
        services.AddScoped<JobHot.Application.Seekers.ISeekerSearchRepository, JobHot.Infrastructure.Persistence.EfSeekerSearchRepository>();
        services.AddScoped<JobHot.Application.Reminders.IReminderRepository, JobHot.Infrastructure.Persistence.EfReminderRepository>();
        services.AddScoped<JobHot.Application.Reminders.IReminderMailer, ReminderMailer>();
        services.AddHttpContextAccessor();
        services.TryAddSingleton<Email.RecipientLanguage>();
        services.AddSingleton<IEmailSender, QueuedEmailSender>();
        services.AddSingleton<IEmailTransport>(provider =>
            string.IsNullOrWhiteSpace(provider.GetRequiredService<IOptions<SmtpOptions>>().Value.Host)
                ? ActivatorUtilities.CreateInstance<LoggingEmailTransport>(provider)
                : ActivatorUtilities.CreateInstance<SmtpEmailTransport>(provider));
        services.AddHostedService<EmailDispatcher>();
        services.AddHealthChecks().AddCheck<DatabaseHealthCheck>("database", tags: ["ready"]);

        return services;
    }

    /// <summary>
    /// <c>Storage:Path</c> is the directory for uploaded files. Development defaults to <c>App_Data/files</c> next to the application (git-ignored);
    /// anywhere else it must be set explicitly, because a default inside the container would silently lose every upload on the next deploy.
    /// </summary>
    private static string ResolveStoragePath(IConfiguration configuration, IHostEnvironment environment)
    {
        var configured = configuration["Storage:Path"];
        if (!string.IsNullOrWhiteSpace(configured)) return configured;

        if (environment.IsDevelopment()) return Path.Combine(environment.ContentRootPath, "App_Data", "files");

        throw new InvalidOperationException(
            "Configuration 'Storage:Path' is not set. Point it at a persistent volume (Storage__Path environment variable); uploaded CVs and avatars are stored there.");
    }

    /// <summary>
    /// <c>Security:HashKey</c> is a base64 string of at least 32 random bytes (user-secrets / environment variable, never committed).
    /// Development may run without one — a throw-away key is generated, so codes sent before a restart stop working.
    /// Anywhere else the application refuses to start rather than hash with a guessable key.
    /// </summary>
    private static byte[] ResolveHashKey(IConfiguration configuration, IHostEnvironment environment)
    {
        var configured = configuration["Security:HashKey"];

        if (string.IsNullOrWhiteSpace(configured))
        {
            if (environment.IsDevelopment()) return RandomNumberGenerator.GetBytes(HmacHasher.MinKeyBytes);

            throw new InvalidOperationException(
                "Configuration 'Security:HashKey' is not set. Generate one with `openssl rand -base64 32` and set it with user-secrets " +
                "or the Security__HashKey environment variable; never commit it.");
        }

        try
        {
            var key = Convert.FromBase64String(configured);
            if (key.Length >= HmacHasher.MinKeyBytes) return key;
        }
        catch (FormatException)
        {
            // handled below with the same message
        }

        throw new InvalidOperationException("Configuration 'Security:HashKey' must be base64 text that decodes to at least 32 bytes.");
    }
}
