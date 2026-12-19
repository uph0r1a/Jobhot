using System.Diagnostics;
using System.Text.RegularExpressions;

namespace JobHot.Api.ErrorTracking;

public sealed record ErrorFrame(string? Module, string? Function, string? FileName, int? Line, int? Column, bool InApp);

public sealed record ErrorException(string Type, string Value, IReadOnlyList<ErrorFrame> Frames);

/// <summary>
/// One thing to tell the tracker, already free of personal data: a type, a scrubbed message, stack frames. There is deliberately no field for a request, a user, headers,
/// cookies, a body or a query string: an event cannot carry what it has no place for.
/// </summary>
public sealed partial record ErrorEvent(string Platform, string Source, string Level, string? Logger, string? Message, IReadOnlyList<ErrorException> Exceptions, IReadOnlyList<string>? Fingerprint = null)
{
    private const int MaxFrames = 50;
    private const int MaxChain = 5;

    [GeneratedRegex(@"^<(?<name>[^>]+)>d__\d+$")]
    private static partial Regex StateMachine();

    /// <summary>From a log entry (or an unhandled exception): the exception chain, innermost first as the tracker wants it, with a scrubbed message.</summary>
    public static ErrorEvent FromLog(string category, LogLevel level, string? message, Exception? exception)
    {
        var scrubbed = ErrorScrubber.Message(message);
        var chain = new List<ErrorException>();
        for (var e = exception; e is not null && chain.Count < MaxChain; e = e.InnerException)
            chain.Add(new ErrorException(e.GetType().FullName ?? e.GetType().Name, ErrorScrubber.Message(e.Message), Frames(e)));
        chain.Reverse();

        // An error without an exception is grouped by where it was logged and what it said (numbers and addresses are already scrubbed out of the text).
        IReadOnlyList<string>? fingerprint = chain.Count == 0 ? [category, scrubbed] : null;
        return new ErrorEvent("csharp", "api", level == LogLevel.Critical ? "fatal" : "error", category, scrubbed, chain, fingerprint);
    }

    private static List<ErrorFrame> Frames(Exception e)
    {
        var frames = new List<ErrorFrame>();
        foreach (var frame in new StackTrace(e, false).GetFrames())
        {
            var method = frame.GetMethod();
            if (method is null) continue;
            var type = method.DeclaringType;
            var function = method.Name;
            // `Service.<DoWorkAsync>d__12.MoveNext` is the same place in every build: report it as `Service.DoWorkAsync`.
            if (type is not null && StateMachine().Match(type.Name) is { Success: true } sm && type.DeclaringType is not null)
            {
                function = sm.Groups["name"].Value;
                type = type.DeclaringType;
            }

            var module = type?.FullName;
            frames.Add(new ErrorFrame(module, function, null, null, null, module?.StartsWith("JobHot.", StringComparison.Ordinal) == true));
            if (frames.Count >= MaxFrames) break;
        }

        frames.Reverse(); // the tracker wants the oldest call first
        return frames;
    }
}
