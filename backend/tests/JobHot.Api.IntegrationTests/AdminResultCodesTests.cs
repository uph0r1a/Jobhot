using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// NEW-117 on the real stack: an administrator's write never answers success for something that did not happen. Every write on an id that does
/// not exist is 404, a repeated approval is 409, a repeated delete is 404, an administrator account is 403, a duplicate is 409, and the audit
/// log holds only the changes that were made. The single rules are <c>AdminServiceTests</c>, and <c>AdminWriteValidationTests</c> (NEW-05)
/// covers duplicates, invalid values and protected accounts in more detail. Returns early when <c>JOBHOT_TEST_DB</c> is unset.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class AdminResultCodesTests(DatabaseFixture database)
{
    private const string Password = "New117-Test#2026"; // pragma: allowlist secret
    private const int Missing = 2_000_000_000;

    [Fact]
    public async Task Missing_repeated_protected_and_duplicate_writes_are_never_a_success()
    {
        if (!database.Available) return;
        var connection = database.ConnectionString!;

        await using var scope = new TestScope(database, "new117");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
        var category = "NEW117-" + scope.Token;

        var created = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", scope.Email("admin"), "--name", "NEW-117 admin"]);
        Assert.True(created.ExitCode == 0 && !created.TimedOut, "admin create failed:\n" + created.Output);
        const string marker = "Password (shown once, stored nowhere else): ";
        var adminPassword = created.Output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(marker, StringComparison.Ordinal))[marker.Length..];

        using var api = await RunningApi.StartAsync("Development", settings);
        var http = api.Client;

        async Task<(HttpStatusCode Status, string Body)> Send(HttpMethod method, string path, string? token, object? body = null)
        {
            using var request = new HttpRequestMessage(method, path);
            if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            if (body is not null) request.Content = JsonContent.Create(body);
            using var response = await http.SendAsync(request);
            return (response.StatusCode, await response.Content.ReadAsStringAsync());
        }

        async Task<string> Expect(HttpMethod method, string path, string? token, object? body, HttpStatusCode status)
        {
            var reply = await Send(method, path, token, body);
            Assert.True(reply.Status == status, $"{method} {path} expecting {(int)status}: got {(int)reply.Status} {reply.Body}\n--- API output ---\n{api.Output}");
            return reply.Body;
        }

        async Task Refused(string token, HttpMethod method, string path, object? body, HttpStatusCode status, string code)
        {
            var text = await Expect(method, path, token, body, status);
            using var problem = JsonDocument.Parse(text);
            Assert.True(problem.RootElement.GetProperty("code").GetString() == code, $"{method} {path} expecting {code}: {text}");
        }

        async Task<string> Login(string email, string password)
        {
            using var json = JsonDocument.Parse(await Expect(HttpMethod.Post, "/api/v1/auth/login", null, new { email, password }, HttpStatusCode.OK));
            return json.RootElement.GetProperty("accessToken").GetString()!;
        }

        try
        {
            var admin = await Login(scope.Email("admin"), adminPassword);
            var adminId = await Scalar(connection, "SELECT id FROM users WHERE email = @value", scope.Email("admin"));

            // Nothing there: every admin write that takes an id.
            var missing = new (HttpMethod Method, string Path, object? Body, string Code)[]
            {
                (HttpMethod.Patch, $"/users/{Missing}", new { fullName = "Nobody" }, "user.not_found"),
                (HttpMethod.Delete, $"/users/{Missing}", null, "user.not_found"),
                (HttpMethod.Put, $"/users/{Missing}/verification", new { verified = true, company = "Nobody Ltd" }, "employer.not_found"),
                (HttpMethod.Patch, $"/jobs/{Missing}", new { title = "Nothing" }, "job.not_found"),
                (HttpMethod.Post, $"/jobs/{Missing}/approve", null, "job.not_found"),
                (HttpMethod.Post, $"/jobs/{Missing}/reject", new { reason = "No such posting" }, "job.not_found"),
                (HttpMethod.Post, $"/jobs/{Missing}/reopen", null, "job.not_found"),
                (HttpMethod.Delete, $"/jobs/{Missing}", null, "job.not_found"),
                (HttpMethod.Put, $"/categories/{Missing}", new { name = category + " none" }, "category.not_found"),
                (HttpMethod.Delete, $"/categories/{Missing}", null, "category.not_found"),
                (HttpMethod.Put, $"/messages/{Missing}/status", new { status = "resolved" }, "message.not_found"),
                (HttpMethod.Put, $"/ratings/{Missing}/publication", new { published = true }, "rating.not_found"),
            };
            foreach (var (method, path, body, code) in missing) await Refused(admin, method, "/api/v1/admin" + path, body, HttpStatusCode.NotFound, code);

            // Protected and duplicate.
            await Refused(admin, HttpMethod.Delete, $"/api/v1/admin/users/{adminId}", null, HttpStatusCode.Forbidden, "admin.protected_account");
            await Expect(HttpMethod.Post, "/api/v1/admin/categories", admin, new { name = category }, HttpStatusCode.Created);
            await Refused(admin, HttpMethod.Post, "/api/v1/admin/categories", new { name = category }, HttpStatusCode.Conflict, "category.name_taken");

            // Done once: the second time is not a success.
            await Expect(HttpMethod.Post, "/api/v1/auth/register", null, new { fullName = "NEW-117 employer", email = scope.Email("emp"), password = Password, role = "employer", company = "NEW-117 Ltd", acceptTerms = true }, HttpStatusCode.Created);
            var employer = await Login(scope.Email("emp"), Password);
            await Expect(HttpMethod.Put, "/api/v1/employer/company", employer, new { company = "NEW-117 Ltd", address = "Hà Nội", bio = "Test company" }, HttpStatusCode.OK);
            using var posted = JsonDocument.Parse(await Expect(HttpMethod.Post, "/api/v1/employer/jobs", employer,
                new { title = "NEW-117 posting", description = "Test posting", location = "Hà Nội", workType = "Full-time", level = "Nhân viên", deadline = "2099-01-01", quantity = 1 },
                HttpStatusCode.Created));
            var job = posted.RootElement.GetProperty("id").GetInt32();

            await Expect(HttpMethod.Post, $"/api/v1/admin/jobs/{job}/approve", admin, null, HttpStatusCode.NoContent);
            await Refused(admin, HttpMethod.Post, $"/api/v1/admin/jobs/{job}/approve", null, HttpStatusCode.Conflict, "job.already_active");
            await Expect(HttpMethod.Delete, $"/api/v1/admin/jobs/{job}", admin, null, HttpStatusCode.NoContent);
            await Refused(admin, HttpMethod.Delete, $"/api/v1/admin/jobs/{job}", null, HttpStatusCode.NotFound, "job.not_found");
            await Refused(admin, HttpMethod.Post, $"/api/v1/admin/jobs/{job}/approve", null, HttpStatusCode.NotFound, "job.not_found");

            // Only what happened is on record: the category added, the approval and the deletion.
            Assert.Equal(3L, await Scalar(connection, "SELECT COUNT(*) FROM admin_audit_log WHERE admin_id = @value", adminId.ToString(System.Globalization.CultureInfo.InvariantCulture)));
        }
        finally
        {
            await using var db = await database.OpenAsync();
            await using var command = new MySqlCommand("DELETE FROM categories WHERE name = @name", db);
            command.Parameters.AddWithValue("@name", category);
            await command.ExecuteNonQueryAsync();
        }
    }

    private static async Task<long> Scalar(string connection, string sql, string value)
    {
        await using var db = new MySqlConnection(connection);
        await db.OpenAsync();
        await using var command = new MySqlCommand(sql, db);
        command.Parameters.AddWithValue("@value", value);
        return Convert.ToInt64(await command.ExecuteScalarAsync(), System.Globalization.CultureInfo.InvariantCulture);
    }
}
