using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// Just enough SMTP on a loopback port to receive the API's mail. While held, a connection gets no greeting, so whoever sends waits: a request that
/// answers meanwhile did not send the mail itself. Recipients are recorded once a message has been accepted.
/// </summary>
public sealed class HeldMailServer : IDisposable
{
    private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
    private readonly CancellationTokenSource _stop = new();
    private volatile TaskCompletionSource _gate = Opened();

    public HeldMailServer()
    {
        _listener.Start();
        _ = AcceptAsync();
    }

    public int Port => ((IPEndPoint)_listener.LocalEndpoint).Port;

    public ConcurrentQueue<string> Delivered { get; } = new();

    public void Hold() => _gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

    public void Release() => _gate.TrySetResult();

    public int CountFor(string address) => Delivered.Count(to => to.Equals(address, StringComparison.OrdinalIgnoreCase));

    public void Dispose()
    {
        _stop.Cancel();
        _listener.Stop();
        _gate.TrySetResult();
        _stop.Dispose();
    }

    private static TaskCompletionSource Opened()
    {
        var gate = new TaskCompletionSource();
        gate.SetResult();
        return gate;
    }

    private async Task AcceptAsync()
    {
        var stop = _stop.Token;
        try
        {
            while (true) _ = ServeAsync(await _listener.AcceptTcpClientAsync(stop));
        }
        catch (Exception e) when (e is OperationCanceledException or SocketException or ObjectDisposedException)
        {
            // stopped
        }
    }

    private async Task ServeAsync(TcpClient client)
    {
        using var connection = client;
        try
        {
            await _gate.Task;
            var stream = connection.GetStream();
            using var reader = new StreamReader(stream, Encoding.ASCII);
            await using var writer = new StreamWriter(stream, Encoding.ASCII) { NewLine = "\r\n", AutoFlush = true };
            var recipients = new List<string>();
            var inData = false;
            await writer.WriteLineAsync("220 held.test ready");
            while (await reader.ReadLineAsync() is { } line)
            {
                if (inData)
                {
                    if (line != ".") continue;
                    inData = false;
                    foreach (var to in recipients) Delivered.Enqueue(to);
                    recipients.Clear();
                    await writer.WriteLineAsync("250 accepted");
                }
                else if (line.StartsWith("RCPT TO:", StringComparison.OrdinalIgnoreCase))
                {
                    recipients.Add(line[8..].Trim().Trim('<', '>'));
                    await writer.WriteLineAsync("250 ok");
                }
                else if (line.Equals("DATA", StringComparison.OrdinalIgnoreCase))
                {
                    inData = true;
                    await writer.WriteLineAsync("354 go on");
                }
                else if (line.StartsWith("QUIT", StringComparison.OrdinalIgnoreCase))
                {
                    await writer.WriteLineAsync("221 bye");
                    return;
                }
                else
                {
                    await writer.WriteLineAsync("250 ok");
                }
            }
        }
        catch (Exception e) when (e is IOException or SocketException or ObjectDisposedException)
        {
            // the sender gave up
        }
    }
}
