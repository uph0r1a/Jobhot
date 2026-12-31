using JobHot.Application.Maintenance;

namespace JobHot.Api.Cli;

/// <summary>
/// <c>dotnet JobHot.Api.dll maintenance run</c>: closes expired postings and deletes spent codes and ended sessions, then exits (FEAT-13).
/// A scheduler runs it (deploy/systemd/jobhot-maintenance.timer). Exit codes: 0 done, 2 wrong usage, 3 the database failed.
/// </summary>
public static class MaintenanceCommand
{
    public const string Name = "maintenance";

    public static bool IsRequested(string[] args) => args.Length > 0 && string.Equals(args[0], Name, StringComparison.Ordinal);

    public static async Task<int> RunAsync(IServiceProvider services, string[] args, TextWriter output, TextWriter error, CancellationToken ct)
    {
        if (args is not [_, "run"])
        {
            await error.WriteLineAsync("Usage: JobHot.Api maintenance run");
            return 2;
        }

        try
        {
            await using var scope = services.CreateAsyncScope();
            var done = await scope.ServiceProvider.GetRequiredService<MaintenanceService>().RunAsync(ct);
            await output.WriteLineAsync($"Maintenance: {done.JobsClosed} expired posting(s) closed; deleted {done.PasswordResets} password-reset row(s), {done.Sessions} ended session(s), {done.EmailChanges} e-mail code(s).");
            var reminders = await scope.ServiceProvider.GetRequiredService<JobHot.Application.Reminders.ReminderService>().RunAsync(ct);
            await output.WriteLineAsync($"Reminders: {reminders} sent.");
            return 0;
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            await error.WriteLineAsync($"Maintenance stopped ({exception.GetType().Name}): {exception.Message}");
            return 3;
        }
    }
}
