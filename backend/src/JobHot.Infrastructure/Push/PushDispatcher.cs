using System.Threading.Channels;
using JobHot.Application.Push;
using JobHot.Domain;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace JobHot.Infrastructure.Push;

/// <summary>Requests only enqueue; this worker talks to the push services. A notification still queued at shutdown is lost, which is acceptable.</summary>
internal sealed class PushDispatcher(IServiceScopeFactory scopes, IHttpClientFactory clients, ILogger<PushDispatcher> logger) : BackgroundService, IPushNotifier
{
    public const string ClientName = "web-push";

    private readonly Channel<(int Id, ApplicationStatus Status)> queue =
        Channel.CreateBounded<(int, ApplicationStatus)>(new BoundedChannelOptions(500) { FullMode = BoundedChannelFullMode.DropOldest });

    public void ApplicationStatusChanged(int applicationId, ApplicationStatus status) => queue.Writer.TryWrite((applicationId, status));

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var (id, status) in queue.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                using var http = clients.CreateClient(ClientName);
                var failed = await scope.ServiceProvider.GetRequiredService<PushSender>().SendStatusChangeAsync(http, id, status, stoppingToken);
                // Endpoints are capability URLs, so they are never logged.
                if (failed > 0) logger.LogWarning("Push: {Failed} notification(s) for application {ApplicationId} were not accepted.", failed, id);
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                logger.LogError(e, "Push for application {ApplicationId} failed.", id);
            }
        }
    }
}
