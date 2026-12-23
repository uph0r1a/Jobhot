using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// The real <c>JobHot.Api</c> build running as a child process on a free local port, for cases that call it over HTTP (MIG-10). Unlike
/// <see cref="ApiProcess.RunAsync"/> it does not wait for the process to stop: <see cref="StartAsync"/> returns once <c>/health/live</c> answers and
/// <see cref="Dispose"/> stops it. Everything the API printed is in <see cref="Output"/> for the failure message.
/// </summary>
public sealed class RunningApi : IDisposable
{
    private readonly Process _process;
    private readonly StringBuilder _output = new();
    private readonly object _gate = new();

    private RunningApi(Process process, HttpClient client)
    {
        _process = process;
        Client = client;
    }

    /// <summary>Points at the running API; relative addresses such as <c>/api/v1/jobs</c> work.</summary>
    public HttpClient Client { get; }

    public string Output
    {
        get
        {
            lock (_gate) return _output.ToString();
        }
    }

    public static async Task<RunningApi> StartAsync(string environment, IReadOnlyDictionary<string, string> settings, TimeSpan? timeout = null)
    {
        var port = FreePort();
        var info = ApiProcess.Prepare(environment, settings, $"http://127.0.0.1:{port}");
        var process = new Process { StartInfo = info };
        var client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}"), Timeout = TimeSpan.FromSeconds(30) };
        var api = new RunningApi(process, client);
        process.OutputDataReceived += (_, e) => api.Collect(e.Data);
        process.ErrorDataReceived += (_, e) => api.Collect(e.Data);
        process.Start();
        process.StandardInput.Close();
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();

        var deadline = DateTime.UtcNow + (timeout ?? TimeSpan.FromSeconds(90));
        while (DateTime.UtcNow < deadline)
        {
            if (process.HasExited)
            {
                var exited = api.Output;
                api.Dispose();
                throw new InvalidOperationException($"The API stopped during start-up (exit code {process.ExitCode}).\n{exited}");
            }

            try
            {
                using var response = await client.GetAsync("/health/live");
                if (response.StatusCode == HttpStatusCode.OK) return api;
            }
            catch (HttpRequestException)
            {
                // not listening yet
            }

            await Task.Delay(250);
        }

        var output = api.Output;
        api.Dispose();
        throw new TimeoutException($"The API did not answer /health/live within the time allowed.\n{output}");
    }

    public void Dispose()
    {
        Client.Dispose();
        try
        {
            if (!_process.HasExited) _process.Kill(entireProcessTree: true);
            _process.WaitForExit(10_000);
        }
        catch (InvalidOperationException)
        {
            // already gone
        }

        _process.Dispose();
    }

    private void Collect(string? line)
    {
        if (line is null) return;
        lock (_gate) _output.AppendLine(line);
    }

    private static int FreePort()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            return ((IPEndPoint)listener.LocalEndpoint).Port;
        }
        finally
        {
            listener.Stop();
        }
    }
}
