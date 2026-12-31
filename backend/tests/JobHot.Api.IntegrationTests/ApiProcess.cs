using System.Diagnostics;
using System.Text;

namespace JobHot.Api.IntegrationTests;

/// <summary>How one run of the API ended. <see cref="TimedOut"/> means it was still running (it started instead of refusing) and was killed.</summary>
public sealed record ApiRun(int ExitCode, bool TimedOut, string Output);

/// <summary>
/// Runs the real <c>JobHot.Api</c> build as a child process with exactly the settings a test names, the way a container would start it, and returns
/// everything it printed. Nothing is inherited from the developer's shell that could change the outcome (no stray <c>ConnectionStrings__…</c>).
/// </summary>
public static class ApiProcess
{
    // Configuration roots the API reads from the environment. A value left over in the shell must never turn a refusal into a start.
    private static readonly string[] ConfigurationPrefixes =
    [
        "ConnectionStrings__", "Security__", "DataProtection__", "Email__", "ErrorTracking__", "Cors__", "ForwardedHeaders__",
        "RateLimiting__", "Auth__", "Database__",
    ];

    private static readonly string[] HostVariables = ["ASPNETCORE_ENVIRONMENT", "DOTNET_ENVIRONMENT", "ASPNETCORE_URLS", "DOTNET_URLS"];

    /// <summary>The API to run: <c>JOBHOT_API_DLL</c> when set, else the Debug or Release build next to this solution.</summary>
    public static string Locate()
    {
        var fromEnvironment = Environment.GetEnvironmentVariable("JOBHOT_API_DLL");
        if (!string.IsNullOrWhiteSpace(fromEnvironment))
            return File.Exists(fromEnvironment) ? Path.GetFullPath(fromEnvironment) : throw new FileNotFoundException($"JOBHOT_API_DLL points to a file that does not exist: {fromEnvironment}");

        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            if (!File.Exists(Path.Combine(dir.FullName, "JobHot.slnx"))) continue;
            // The configuration this test project was built in comes first, so a Release run does not pick up a stale Debug build.
            var configuration = AppContext.BaseDirectory.Contains($"{Path.DirectorySeparatorChar}Release{Path.DirectorySeparatorChar}", StringComparison.Ordinal) ? "Release" : "Debug";
            foreach (var name in new[] { configuration, configuration == "Release" ? "Debug" : "Release" })
            {
                var candidate = Path.Combine(dir.FullName, "src", "JobHot.Api", "bin", name, "net10.0", "JobHot.Api.dll");
                if (File.Exists(candidate)) return candidate;
            }
        }

        throw new FileNotFoundException("JobHot.Api.dll was not found. Build the solution first (dotnet build backend/JobHot.slnx) or set JOBHOT_API_DLL.");
    }

    /// <summary>
    /// The start-up description shared by <see cref="RunAsync"/> and <see cref="RunningApi"/>: the real build, started from its own folder, with
    /// every configuration variable the shell may hold removed first and then exactly <paramref name="settings"/> set.
    /// </summary>
    internal static ProcessStartInfo Prepare(string environment, IReadOnlyDictionary<string, string> settings, string urls, IReadOnlyList<string>? arguments = null)
    {
        var dll = Locate();
        var info = new ProcessStartInfo("dotnet")
        {
            WorkingDirectory = Path.GetDirectoryName(dll)!, // the content root: appsettings.json sits next to the DLL
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            RedirectStandardInput = true,
            UseShellExecute = false,
        };
        info.ArgumentList.Add(dll);
        foreach (var argument in arguments ?? Array.Empty<string>()) info.ArgumentList.Add(argument);

        foreach (var key in info.Environment.Keys.ToList())
        {
            var configuration = ConfigurationPrefixes.Any(prefix => key.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                || (key.EndsWith("_FILE", StringComparison.Ordinal) && key.Contains("__", StringComparison.Ordinal));
            if (configuration || HostVariables.Contains(key, StringComparer.OrdinalIgnoreCase)) info.Environment.Remove(key);
        }

        info.Environment["ASPNETCORE_ENVIRONMENT"] = environment;
        info.Environment["ASPNETCORE_URLS"] = urls;
        // FEAT-18: these tests sign the seeded admin in with a password only. Production refuses this setting, so it is not set there.
        if (environment != "Production") info.Environment["Auth__RequireAdminTwoFactor"] = "false";
        foreach (var (key, value) in settings) info.Environment[key] = value;
        return info;
    }

    /// <summary>
    /// Starts the API in <paramref name="environment"/> with <paramref name="settings"/> (environment-variable names such as <c>Security__HashKey</c>)
    /// and waits for it to stop. <paramref name="arguments"/> are the command-line arguments, for example <c>admin create --email …</c>.
    /// </summary>
    public static async Task<ApiRun> RunAsync(string environment, IReadOnlyDictionary<string, string> settings, TimeSpan? timeout = null, IReadOnlyList<string>? arguments = null)
    {
        // if it ever does start, it takes a free port and cannot clash with a real instance
        var info = Prepare(environment, settings, "http://127.0.0.1:0", arguments);

        var output = new StringBuilder();
        var gate = new object();
        void Collect(string? line)
        {
            if (line is null) return;
            lock (gate) output.AppendLine(line);
        }

        using var process = new Process { StartInfo = info };
        process.OutputDataReceived += (_, e) => Collect(e.Data);
        process.ErrorDataReceived += (_, e) => Collect(e.Data);
        process.Start();
        process.StandardInput.Close();
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();

        using var cts = new CancellationTokenSource(timeout ?? TimeSpan.FromSeconds(60));
        var timedOut = false;
        try
        {
            await process.WaitForExitAsync(cts.Token);
            process.WaitForExit(); // flushes the asynchronous output readers
        }
        catch (OperationCanceledException)
        {
            timedOut = true;
            process.Kill(entireProcessTree: true);
            await process.WaitForExitAsync(CancellationToken.None);
        }

        lock (gate) return new ApiRun(process.ExitCode, timedOut, output.ToString());
    }
}
