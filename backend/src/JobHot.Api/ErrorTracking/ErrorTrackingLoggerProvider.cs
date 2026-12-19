using Microsoft.Extensions.Logging.Abstractions;

namespace JobHot.Api.ErrorTracking;

/// <summary>
/// Hands every log entry at level Error or Critical to the reporter: the unhandled-exception handler, background services (the mail dispatcher) and anything else
/// that logs an error all end up in the tracker without each of them having to know about it. Entries below Error cost one comparison. The tracker's own
/// categories are skipped, so a failing tracker cannot report itself.
/// </summary>
public sealed class ErrorTrackingLoggerProvider(IErrorReporter reporter) : ILoggerProvider
{
    public ILogger CreateLogger(string categoryName) =>
        reporter.Enabled && !categoryName.StartsWith("JobHot.Api.ErrorTracking", StringComparison.Ordinal) ? new Logger(categoryName, reporter) : NullLogger.Instance;

    public void Dispose()
    {
    }

    private sealed class Logger(string category, IErrorReporter reporter) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Error;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel)) return;
            try
            {
                reporter.TryCapture(ErrorEvent.FromLog(category, logLevel, formatter(state, exception), exception));
            }
            catch
            {
                // error tracking never makes an error worse
            }
        }
    }
}
