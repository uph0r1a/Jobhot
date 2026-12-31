using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// NEW-16 on the real stack (EF Core + MariaDB): an administrator removes an employer who has live postings. The postings are closed by the same
/// transaction that removes the account, so none is ever left open without an owner. The status code and the closed list are also in
/// <c>tests/e2e/e2e.py</c> (fake repositories); the transaction can only be seen here. Returns early when <c>JOBHOT_TEST_DB</c> is unset.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class EmployerRemovalTests(DatabaseFixture database)
{
    private const int LockWaitTimeout = 1205;

    private static readonly string Password = "Aa1#" + Guid.NewGuid().ToString("N"); // pragma: allowlist secret (made per run)

    [Fact]
    public async Task Removing_an_employer_closes_their_live_jobs_in_the_same_transaction()
    {
        if (!database.Available) return;

        await using var scope = new TestScope(database, "new16");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));

        var made = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", scope.Email("admin"), "--name", "NEW-16 admin"]);
        Assert.True(made.ExitCode == 0 && !made.TimedOut, made.Output);
        const string marker = "Password (shown once, stored nowhere else): ";
        var adminPassword = made.Output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(marker, StringComparison.Ordinal))[marker.Length..];

        using var api = await RunningApi.StartAsync("Development", settings);
        var http = api.Client;

        async Task<JsonElement> Send(HttpMethod method, string path, string? token, object? body, HttpStatusCode expected)
        {
            using var request = new HttpRequestMessage(method, "/api/v1" + path) { Content = body is null ? null : JsonContent.Create(body) };
            if (token is not null) request.Headers.Authorization = new("Bearer", token);
            using var response = await http.SendAsync(request);
            var text = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"{method} {path}: {(int)response.StatusCode} {text}\n{api.Output}");
            return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
        }

        async Task<string> Login(string email, string password) =>
            (await Send(HttpMethod.Post, "/auth/login", null, new { email, password }, HttpStatusCode.OK)).GetProperty("accessToken").GetString()!;

        async Task<string> RegisterEmployer(string who)
        {
            await Send(HttpMethod.Post, "/auth/register", null, new { fullName = "NEW-16 " + who, email = scope.Email(who), password = Password, role = "employer", company = $"NEW-16 {who} Co", acceptTerms = true }, HttpStatusCode.Created);
            return await Login(scope.Email(who), Password);
        }

        var leaving = await RegisterEmployer("leaving");
        var staying = await RegisterEmployer("staying");
        var admin = await Login(scope.Email("admin"), adminPassword);

        async Task<int> PostJob(string token, string title)
        {
            var job = new { title = $"NEW-16 {scope.Token} {title}", description = "Phát triển API", location = "Hà Nội", workType = "Full-time", level = "Nhân viên", deadline = "2099-01-01", quantity = 1 };
            return (await Send(HttpMethod.Post, "/employer/jobs", token, job, HttpStatusCode.Created)).GetProperty("id").GetInt32();
        }

        Task Approve(int id) => Send(HttpMethod.Post, $"/admin/jobs/{id}/approve", admin, null, HttpStatusCode.NoContent);

        var firstActive = await PostJob(leaving, "active one");
        var secondActive = await PostJob(leaving, "active two");
        var waiting = await PostJob(leaving, "waiting for approval");
        var rejected = await PostJob(leaving, "rejected");
        var bystander = await PostJob(staying, "another employer");
        await Approve(firstActive);
        await Approve(secondActive);
        await Approve(bystander);
        await Send(HttpMethod.Post, $"/admin/jobs/{rejected}/reject", admin, new { reason = "NEW-16" }, HttpStatusCode.NoContent);
        foreach (var id in new[] { firstActive, secondActive, bystander }) await Send(HttpMethod.Get, $"/jobs/{id}", null, null, HttpStatusCode.OK);

        var users = await Send(HttpMethod.Get, "/admin/users?search=" + Uri.EscapeDataString(scope.Email("leaving")), admin, null, HttpStatusCode.OK);
        var userId = users.GetProperty("items")[0].GetProperty("id").GetInt32();

        try
        {
            // Hold the employer's account row, so the removal stops after it has written the jobs and before it has finished.
            await using var holder = await database.OpenAsync();
            await using var held = await holder.BeginTransactionAsync();
            await using (var hold = new MySqlCommand("SELECT id FROM users WHERE id = @id FOR UPDATE", holder, held))
            {
                hold.Parameters.AddWithValue("@id", userId);
                Assert.NotNull(await hold.ExecuteScalarAsync());
            }

            var removal = Send(HttpMethod.Delete, $"/admin/users/{userId}", admin, null, HttpStatusCode.NoContent);

            await WaitUntilRowLockedAsync(firstActive, removal);
            // The jobs are written but not committed: nobody else sees them closed while the account is still there.
            Assert.Equal("active", await StatusAsync(firstActive));
            Assert.Equal("active", await StatusAsync(secondActive));
            Assert.Equal("pending", await StatusAsync(waiting));

            await held.RollbackAsync(); // lets the removal finish
            await removal;

            foreach (var id in new[] { firstActive, secondActive, waiting }) Assert.Equal("closed", await StatusAsync(id));
            Assert.Equal("rejected", await StatusAsync(rejected)); // it was not live, so it keeps its decision
            Assert.Equal("active", await StatusAsync(bystander));
            Assert.Equal(1L, await CountAsync("SELECT COUNT(*) FROM users WHERE id = @id AND deleted_at IS NOT NULL", userId));
            // No live posting anywhere belongs to a removed account.
            Assert.Equal(0L, await CountAsync(
                "SELECT COUNT(*) FROM jobs j JOIN employers e ON e.id = j.company_id JOIN users u ON u.id = e.user_id " +
                "WHERE j.deleted_at IS NULL AND j.status IN ('pending', 'active') AND u.deleted_at IS NOT NULL", userId));

            foreach (var id in new[] { firstActive, secondActive }) await Send(HttpMethod.Get, $"/jobs/{id}", null, null, HttpStatusCode.NotFound);
            await Send(HttpMethod.Get, $"/jobs/{bystander}", null, null, HttpStatusCode.OK);
        }
        finally
        {
            // The removal renames the account, which would hide it (and its jobs) from TestScope's clean-up by e-mail.
            await using var db = await database.OpenAsync();
            await using var restore = new MySqlCommand("UPDATE users SET email = @e WHERE id = @id", db);
            restore.Parameters.AddWithValue("@e", scope.Email("leaving"));
            restore.Parameters.AddWithValue("@id", userId);
            await restore.ExecuteNonQueryAsync();
        }
    }

    private async Task<string> StatusAsync(int jobId)
    {
        await using var db = await database.OpenAsync();
        await using var cmd = new MySqlCommand("SELECT status FROM jobs WHERE id = @id", db);
        cmd.Parameters.AddWithValue("@id", jobId);
        return (string)(await cmd.ExecuteScalarAsync())!;
    }

    private async Task<long> CountAsync(string sql, int id)
    {
        await using var db = await database.OpenAsync();
        await using var cmd = new MySqlCommand(sql, db);
        cmd.Parameters.AddWithValue("@id", id);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync());
    }

    /// <summary>Returns once another transaction holds the job's row, which is how an uncommitted write shows from outside.</summary>
    private async Task WaitUntilRowLockedAsync(int jobId, Task removal)
    {
        await using var db = await database.OpenAsync();
        var deadline = DateTime.UtcNow.AddSeconds(15);
        while (DateTime.UtcNow < deadline)
        {
            if (removal.IsCompleted)
            {
                await removal; // shows its own failure, if that is why
                Assert.Fail("The removal finished although the account row was held.");
            }

            try
            {
                await using var probe = new MySqlCommand("SELECT id FROM jobs WHERE id = @id FOR UPDATE NOWAIT", db);
                probe.Parameters.AddWithValue("@id", jobId);
                await probe.ExecuteScalarAsync();
            }
            catch (MySqlException exception) when (exception.Number == LockWaitTimeout)
            {
                return;
            }

            await Task.Delay(50);
        }

        Assert.Fail("The removal did not write the job while its transaction was open.");
    }
}
