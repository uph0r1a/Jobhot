using System.Net.Http.Headers;

namespace JobHot.Api.ErrorTracking;

/// <summary>Posts queued envelopes to the tracker, one at a time, with a short timeout. A tracker that is down costs a warning a minute and nothing else: events are dropped, never retried forever.</summary>
public sealed partial class ErrorSender(ErrorReporter reporter, IHttpClientFactory clients, TimeProvider time, ILogger<ErrorSender> logger) : BackgroundService
{
    public const string ClientName = "error-tracking";
    private long _lastWarning = long.MinValue;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (reporter.Dsn is not { } dsn) return;
        var client = clients.CreateClient(ClientName);
        try
        {
            await foreach (var envelope in reporter.Reader.ReadAllAsync(stoppingToken))
            {
                try
                {
                    using var request = new HttpRequestMessage(HttpMethod.Post, dsn.EnvelopeUri) { Content = new ByteArrayContent(envelope) };
                    request.Content.Headers.ContentType = new MediaTypeHeaderValue(SentryEnvelope.ContentType);
                    request.Headers.TryAddWithoutValidation("X-Sentry-Auth", SentryEnvelope.Auth(dsn));
                    using var response = await client.SendAsync(request, stoppingToken);
                    if (!response.IsSuccessStatusCode) Warn((int)response.StatusCode, null);
                }
                catch (Exception e) when (e is HttpRequestException or TaskCanceledException && !stoppingToken.IsCancellationRequested)
                {
                    Warn(null, e.GetType().Name);
                }
            }
        }
        catch (OperationCanceledException)
        {
            // shutting down: whatever is still queued is dropped
        }
    }

    // At most one warning a minute, and never the address (it holds the project's key) or the response body.
    private void Warn(int? status, string? failure)
    {
        var minute = time.GetUtcNow().ToUnixTimeSeconds() / 60;
        if (minute == _lastWarning) return;
        _lastWarning = minute;
        LogUnreachable(logger, status?.ToString() ?? failure ?? "?", reporter.Dropped);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "The error tracker did not accept an event ({Reason}); events dropped by the limits so far: {Dropped}")]
    private static partial void LogUnreachable(ILogger logger, string reason, long dropped);
}
