using JobHot.Application.Alerts;

namespace JobHot.Api.Cli;

/// <summary>
/// <c>dotnet JobHot.Api.dll job-alerts send</c>: mails the new matches of every saved search with alerts on, once, then exits (FEAT-15).
/// A scheduler runs it (deploy/systemd/jobhot-job-alerts.timer). Exit codes: 0 done, 1 some mails failed, 2 wrong usage, 3 not configured or no database.
/// </summary>
public static class JobAlertsCommand
{
    public const string Name = "job-alerts";

    public static bool IsRequested(string[] args) => args.Length > 0 && string.Equals(args[0], Name, StringComparison.Ordinal);

    public static async Task<int> RunAsync(IServiceProvider services, string[] args, TextWriter output, TextWriter error, CancellationToken ct)
    {
        if (args is not [_, "send"])
        {
            await error.WriteLineAsync("Usage: JobHot.Api job-alerts send");
            return 2;
        }

        // Without a mail server the transport only logs, and every job would be marked as sent without anybody receiving it.
        var configuration = services.GetRequiredService<IConfiguration>();
        if (string.IsNullOrWhiteSpace(configuration["Email:Smtp:Host"]) || !Uri.TryCreate(configuration["Email:Smtp:SiteUrl"], UriKind.Absolute, out _))
        {
            await error.WriteLineAsync("Nothing sent: set Email:Smtp:Host and Email:Smtp:SiteUrl first.");
            return 3;
        }

        try
        {
            await using var scope = services.CreateAsyncScope();
            var outcome = await scope.ServiceProvider.GetRequiredService<SavedSearchService>().SendDigestsAsync(
                scope.ServiceProvider.GetRequiredService<IJobAlertMailer>(),
                exception => error.WriteLine($"A mail was not sent ({exception.GetType().Name})."),
                ct);
            await output.WriteLineAsync($"Job alerts: {outcome.Sent} sent, {outcome.Failed} failed.");
            return outcome.Failed == 0 ? 0 : 1;
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            await error.WriteLineAsync($"Job alerts stopped ({exception.GetType().Name}): {exception.Message}");
            return 3;
        }
    }
}
