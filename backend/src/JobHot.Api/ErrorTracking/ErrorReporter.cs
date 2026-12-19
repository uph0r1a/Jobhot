using System.Threading.Channels;
using Microsoft.Extensions.Options;

namespace JobHot.Api.ErrorTracking;

public interface IErrorReporter
{
    /// <summary>True when a DSN is set. Callers can skip building an event when it is not.</summary>
    bool Enabled { get; }

    /// <summary>Queues the event for sending and returns at once. False: dropped (off, over the per-minute limit, or the queue is full). Never throws.</summary>
    bool TryCapture(ErrorEvent errorEvent, bool fromBrowser = false);
}

/// <summary>
/// Builds the envelope and puts it in a bounded queue; <see cref="ErrorSender"/> posts them. It must be impossible for error tracking to make an error worse: no
/// logging from here (the logger provider that feeds it would loop), no waiting, no exception to the caller, a hard limit per minute and a hard limit on the queue.
/// </summary>
public sealed class ErrorReporter : IErrorReporter
{
    private readonly ErrorTrackingOptions _options;
    private readonly string _environment;
    private readonly TimeProvider _time;
    private readonly Channel<byte[]> _queue = Channel.CreateBounded<byte[]>(new BoundedChannelOptions(100) { FullMode = BoundedChannelFullMode.Wait, SingleReader = true });
    private readonly Lock _gate = new();
    private long _minute = long.MinValue;
    private int _all;
    private int _browser;
    private long _dropped;

    public ErrorReporter(IOptions<ErrorTrackingOptions> options, IHostEnvironment environment, TimeProvider time)
    {
        _options = options.Value;
        _environment = environment.EnvironmentName.ToLowerInvariant();
        _time = time;
        if (SentryDsn.TryParse(_options.Dsn, out var dsn, out _)) Dsn = dsn;
    }

    internal SentryDsn? Dsn { get; }

    internal ChannelReader<byte[]> Reader => _queue.Reader;

    /// <summary>How many events were dropped by the limits since start (the sender reports it when it next logs).</summary>
    internal long Dropped => Interlocked.Read(ref _dropped);

    public bool Enabled => Dsn is not null;

    public bool TryCapture(ErrorEvent errorEvent, bool fromBrowser = false)
    {
        try
        {
            if (Dsn is null) return false;
            var now = _time.GetUtcNow();
            if (!TakePermit(now, fromBrowser)) { Interlocked.Increment(ref _dropped); return false; }

            var release = string.IsNullOrWhiteSpace(_options.Release) ? "unknown" : _options.Release;
            var envelope = SentryEnvelope.Build(errorEvent, _environment, release, now, Guid.NewGuid().ToString("N"));
            if (_queue.Writer.TryWrite(envelope)) return true;
            Interlocked.Increment(ref _dropped);
            return false;
        }
        catch
        {
            return false;
        }
    }

    private bool TakePermit(DateTimeOffset now, bool fromBrowser)
    {
        lock (_gate)
        {
            var minute = now.ToUnixTimeSeconds() / 60;
            if (minute != _minute) { _minute = minute; _all = 0; _browser = 0; }
            if (_all >= _options.MaxEventsPerMinute) return false;
            if (fromBrowser && _browser >= _options.MaxClientEventsPerMinute) return false;
            _all++;
            if (fromBrowser) _browser++;
            return true;
        }
    }
}
