using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// NEW-05: what the admin write routes answer to a duplicate, an invalid value and an attempt on an administrator, on the real API and MariaDB.
/// Each refusal is a JSON problem with a stable <c>code</c> (the field it names) and leaves the row as it was; none is a 5xx. The rules one by one
/// are unit tests (<c>AdminServiceTests</c>); this is the wiring: routes, EF unique indexes and the error contract. Returns early without
/// <c>JOBHOT_TEST_DB</c>, like the rest of the suite.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class AdminWriteValidationTests(DatabaseFixture database)
{
    private const string Password = "New05-Test#2026";

    private sealed record Reply(HttpStatusCode Status, string Body);

    [Fact]
    public async Task Duplicates_invalid_values_and_administrators_are_refused_with_a_problem_and_change_nothing()
    {
        if (!database.Available) return;
        var connection = database.ConnectionString!;

        await using var scope = new TestScope(database, "new05");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
        var prefix = "NEW05-" + Guid.NewGuid().ToString("N")[..8];

        var created = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", scope.Email("admin"), "--name", "NEW-05 admin"]);
        Assert.True(created.ExitCode == 0 && !created.TimedOut, "admin create failed:\n" + created.Output);
        const string marker = "Password (shown once, stored nowhere else): ";
        var adminPassword = created.Output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(marker, StringComparison.Ordinal))[marker.Length..];

        using var api = await RunningApi.StartAsync("Development", settings);
        var http = api.Client;
        try
        {
            foreach (var who in new[] { "first", "second" })
            {
                var registered = await SendAsync(http, HttpMethod.Post, "/api/v1/auth/register", null, new
                {
                    fullName = "NEW-05 " + who,
                    email = scope.Email(who),
                    password = Password,
                    role = "user",
                    acceptTerms = true,
                });
                Assert.True(registered.Status == HttpStatusCode.Created, $"register {who}: {(int)registered.Status} {registered.Body}\n{api.Output}");
            }

            var login = await SendAsync(http, HttpMethod.Post, "/api/v1/auth/login", null, new { email = scope.Email("admin"), password = adminPassword });
            Assert.True(login.Status == HttpStatusCode.OK, $"admin login: {(int)login.Status} {login.Body}\n{api.Output}");
            using var session = JsonDocument.Parse(login.Body);
            var token = session.RootElement.GetProperty("accessToken").GetString()!;

            var adminId = await UserIdAsync(connection, scope.Email("admin"));
            var secondId = await UserIdAsync(connection, scope.Email("second"));

            // Refused: the status, the code that says why, and never an empty or a 5xx answer.
            async Task RefusedAsync(HttpMethod method, string path, object? body, HttpStatusCode status, string code)
            {
                var reply = await SendAsync(http, method, path, token, body);
                var what = $"{method} {path} expecting {(int)status} {code}: got {(int)reply.Status} {reply.Body}\n--- API output ---\n{api.Output}";
                Assert.True(reply.Status == status && reply.Body.Length > 0, what);
                using var problem = JsonDocument.Parse(reply.Body);
                Assert.True(problem.RootElement.GetProperty("code").GetString() == code, what);
            }

            async Task<int> AddCategoryAsync(string name)
            {
                var reply = await SendAsync(http, HttpMethod.Post, "/api/v1/admin/categories", token, new { name });
                Assert.True(reply.Status == HttpStatusCode.Created, $"add {name}: {(int)reply.Status} {reply.Body}\n{api.Output}");
                using var json = JsonDocument.Parse(reply.Body);
                return json.RootElement.GetProperty("id").GetInt32();
            }

            // Categories: the unique name, and the values the form can send.
            await AddCategoryAsync(prefix + " một");
            var two = await AddCategoryAsync(prefix + " hai");
            await RefusedAsync(HttpMethod.Post, "/api/v1/admin/categories", new { name = prefix + " một" }, HttpStatusCode.Conflict, "category.name_taken");
            await RefusedAsync(HttpMethod.Put, $"/api/v1/admin/categories/{two}", new { name = prefix + " một" }, HttpStatusCode.Conflict, "category.name_taken");
            await RefusedAsync(HttpMethod.Post, "/api/v1/admin/categories", new { name = "   " }, HttpStatusCode.BadRequest, "category.name_required");
            await RefusedAsync(HttpMethod.Post, "/api/v1/admin/categories", new { name = prefix + new string('a', 101) }, HttpStatusCode.BadRequest, "category.name_too_long");
            await RefusedAsync(HttpMethod.Post, "/api/v1/admin/categories", new { name = prefix + " ba", icon = "no-such-icon" }, HttpStatusCode.BadRequest, "category.icon_unknown");
            Assert.Equal(2L, await CountAsync(connection, "SELECT COUNT(*) FROM categories WHERE name LIKE @value", prefix + "%"));
            Assert.Equal(1L, await CountAsync(connection, "SELECT COUNT(*) FROM categories WHERE name = @value", prefix + " hai"));

            // Users: the unique address, and the values the form can send.
            var user = $"/api/v1/admin/users/{secondId}";
            await RefusedAsync(HttpMethod.Patch, user, new { email = scope.Email("first") }, HttpStatusCode.Conflict, "profile.email_taken");
            await RefusedAsync(HttpMethod.Patch, user, new { fullName = "  " }, HttpStatusCode.BadRequest, "auth.name_required");
            await RefusedAsync(HttpMethod.Patch, user, new { email = "not-an-address" }, HttpStatusCode.BadRequest, "auth.invalid_email");
            await RefusedAsync(HttpMethod.Patch, user, new { role = "owner" }, HttpStatusCode.BadRequest, "admin.invalid_role");
            await RefusedAsync(HttpMethod.Patch, user, new { status = "gone" }, HttpStatusCode.BadRequest, "admin.invalid_status");
            await RefusedAsync(HttpMethod.Patch, user, new { role = "admin" }, HttpStatusCode.Forbidden, "admin.role_not_assignable");
            Assert.Equal(1L, await CountAsync(connection, "SELECT COUNT(*) FROM users WHERE email = @value AND role = 'user' AND full_name = 'NEW-05 second'", scope.Email("second")));

            // Administrators: not edited, not suspended, not deleted.
            var administrator = $"/api/v1/admin/users/{adminId}";
            await RefusedAsync(HttpMethod.Patch, administrator, new { fullName = "Changed" }, HttpStatusCode.Forbidden, "admin.protected_account");
            await RefusedAsync(HttpMethod.Patch, administrator, new { status = "suspended" }, HttpStatusCode.Forbidden, "admin.protected_account");
            await RefusedAsync(HttpMethod.Delete, administrator, null, HttpStatusCode.Forbidden, "admin.protected_account");
            Assert.Equal(1L, await CountAsync(connection, "SELECT COUNT(*) FROM users WHERE email = @value AND role = 'admin' AND status = 'active' AND deleted_at IS NULL AND full_name = 'NEW-05 admin'", scope.Email("admin")));

            Assert.DoesNotContain("\"LogLevel\":\"Error\"", api.Output);
            Assert.DoesNotContain("\"LogLevel\":\"Critical\"", api.Output);
        }
        finally
        {
            // Accounts go with the scope; categories are not tied to an account.
            await CountAsync(connection, "DELETE FROM categories WHERE name LIKE @value", prefix + "%", write: true);
        }
    }

    private static async Task<Reply> SendAsync(HttpClient http, HttpMethod method, string path, string? token, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body is not null) request.Content = JsonContent.Create(body);
        using var response = await http.SendAsync(request);
        return new Reply(response.StatusCode, await response.Content.ReadAsStringAsync());
    }

    private static async Task<int> UserIdAsync(string connection, string email) =>
        (int)await CountAsync(connection, "SELECT id FROM users WHERE email = @value", email);

    private static async Task<long> CountAsync(string connection, string sql, string value, bool write = false)
    {
        await using var open = new MySqlConnection(connection);
        await open.OpenAsync();
        await using var command = new MySqlCommand(sql, open);
        command.Parameters.AddWithValue("@value", value);
        if (write) return await command.ExecuteNonQueryAsync();
        return Convert.ToInt64(await command.ExecuteScalarAsync(), System.Globalization.CultureInfo.InvariantCulture);
    }
}
