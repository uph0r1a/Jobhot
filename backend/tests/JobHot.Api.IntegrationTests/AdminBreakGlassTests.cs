using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// NEW-128 on the real stack (EF Core + MariaDB): the operator commands against a running API. Returns early when <c>JOBHOT_TEST_DB</c> is unset.
/// The test database keeps administrators from other tests, so the last-administrator refusal is left to the unit tests.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class AdminBreakGlassTests(DatabaseFixture database)
{
    private const string Marker = "Password (shown once, stored nowhere else): ";

    [Fact]
    public async Task Reset_and_suspend_end_sessions_and_reach_the_audit_log()
    {
        if (!database.Available) return;

        await using var scope = new TestScope(database, "new128");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));

        async Task<(int Exit, string Output)> Cli(params string[] arguments)
        {
            var run = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", .. arguments]);
            Assert.False(run.TimedOut, run.Output);
            return (run.ExitCode, run.Output);
        }

        static string PasswordIn(string output) => output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(Marker, StringComparison.Ordinal))[Marker.Length..];

        var keeper = await Cli("create", scope.Email("keeper"));
        var target = await Cli("create", scope.Email("target"));
        Assert.True(keeper.Exit == 0 && target.Exit == 0, keeper.Output + target.Output);

        using var api = await RunningApi.StartAsync("Development", settings);
        var http = api.Client;

        Task<HttpResponseMessage> Login(string email, string password) => http.PostAsJsonAsync("/api/v1/auth/login", new { email, password });

        async Task<string> Token(string email, string password)
        {
            using var response = await Login(email, password);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("accessToken").GetString()!;
        }

        async Task<(HttpStatusCode Status, string Body)> AuditLog(string token)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, "/api/v1/admin/audit-log?pageSize=50&search=" + Uri.EscapeDataString(scope.Email("target")));
            request.Headers.Authorization = new("Bearer", token);
            using var response = await http.SendAsync(request);
            return (response.StatusCode, await response.Content.ReadAsStringAsync());
        }

        var oldSession = await Token(scope.Email("target"), PasswordIn(target.Output));
        await Task.Delay(1100); // tokens carry whole seconds

        var reset = await Cli("reset-password", scope.Email("target"));
        Assert.True(reset.Exit == 0, reset.Output);
        Assert.Equal(HttpStatusCode.Unauthorized, (await AuditLog(oldSession)).Status);
        using (var old = await Login(scope.Email("target"), PasswordIn(target.Output)))
            Assert.NotEqual(HttpStatusCode.OK, old.StatusCode);
        var newSession = await Token(scope.Email("target"), PasswordIn(reset.Output));

        var suspended = await Cli("suspend", scope.Email("target"));
        Assert.True(suspended.Exit == 0, suspended.Output);
        Assert.NotEqual(HttpStatusCode.OK, (await AuditLog(newSession)).Status);
        using (var after = await Login(scope.Email("target"), PasswordIn(reset.Output)))
            Assert.NotEqual(HttpStatusCode.OK, after.StatusCode);
        Assert.Equal(1, (await Cli("suspend", scope.Email("target"))).Exit);

        var log = await AuditLog(await Token(scope.Email("keeper"), PasswordIn(keeper.Output)));
        Assert.Equal(HttpStatusCode.OK, log.Status);
        foreach (var action in new[] { "admin.create", "admin.reset_password", "admin.suspend" })
            Assert.Contains(action, log.Body, StringComparison.Ordinal);
        Assert.DoesNotContain(PasswordIn(reset.Output), log.Body, StringComparison.Ordinal);
    }
}
