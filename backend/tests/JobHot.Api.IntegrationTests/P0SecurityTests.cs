using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// GO-01: the P0 security rows as acceptance cases on the disposable stack (MIG-10): the REAL <c>JobHot.Api</c> process against the scratch MariaDB in
/// <c>JOBHOT_TEST_DB</c>. Each case returns early when the variable is unset (the pattern of <c>FileMetadataAndStorageTests</c>) and removes its accounts, jobs
/// and reset rows at the end through <see cref="TestScope"/>. SEC-01, SEC-02, SEC-05, SEC-06, SEC-07, SEC-08.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class P0SecurityTests(DatabaseFixture database)
{
    private const string Password = "P0-Security#2026"; // pragma: allowlist secret

    // ---- SEC-01: administrator authorisation -------------------------------------------------------------------------------------------------

    [Fact]
    public async Task Sec01_only_the_real_administrator_token_works_and_forged_tokens_answer_401()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "sec01");
        try
        {
            var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
            var adminPassword = await CreateAdminAsync(scope, settings);
            using var api = await RunningApi.StartAsync("Development", settings);
            var http = api.Client;

            await RegisterAsync(api, scope, "seeker", "user", null);
            var admin = await LoginAsync(api, scope.Email("admin"), adminPassword);
            var seeker = await LoginAsync(api, scope.Email("seeker"), Password);

            Assert.Equal(HttpStatusCode.OK, (await Send(http, HttpMethod.Get, "/api/v1/admin/stats", admin)).Status);

            // Tokens built the way the old PHP build accepted them: unsigned, "signed" with a guessed secret, empty, truncated, or somebody else's with one character changed.
            string B64(string s) => Convert.ToBase64String(Encoding.UTF8.GetBytes(s)).TrimEnd('=');
            var payload = B64("{\"id\":1,\"role\":\"admin\",\"exp\":4102444800}");
            var forged = new[]
            {
                payload,
                payload + ".",
                B64("{\"alg\":\"none\"}") + "." + payload + ".",
                B64("{\"alg\":\"HS256\"}") + "." + payload + "." + B64("not-the-key"),
                "x",
                admin[..^2] + (admin.EndsWith("AA", StringComparison.Ordinal) ? "BB" : "AA"),
                seeker + "A",
            };
            foreach (var token in forged)
            {
                Assert.True((await Send(http, HttpMethod.Get, "/api/v1/admin/stats", token)).Status == HttpStatusCode.Unauthorized, $"forged token accepted: {token}\n{api.Output}");
                Assert.Equal(HttpStatusCode.Unauthorized, (await Send(http, HttpMethod.Get, "/index.php?action=admin-get-users", token)).Status);
            }

            Assert.Equal(HttpStatusCode.Unauthorized, (await Send(http, HttpMethod.Get, "/api/v1/admin/users", null)).Status);
            Assert.Equal(HttpStatusCode.Forbidden, (await Send(http, HttpMethod.Get, "/api/v1/admin/users", seeker)).Status); // a real token of the wrong role
            Assert.Equal(HttpStatusCode.Forbidden, (await Send(http, HttpMethod.Get, "/index.php?action=admin-get-users", seeker)).Status);
            Assert.Equal(HttpStatusCode.OK, (await Send(http, HttpMethod.Get, "/index.php?action=admin-get-users", admin)).Status);
            Assert.DoesNotContain("\"LogLevel\":\"Error\"", api.Output);
        }
        finally
        {
            await CleanResetsAsync(scope);
        }
    }

    // ---- SEC-02: account recovery ------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task Sec02_forged_reset_tokens_are_refused_the_real_flow_sets_the_new_password_and_the_token_works_once()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "sec02");
        try
        {
            var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
            using var api = await RunningApi.StartAsync("Development", settings);
            var http = api.Client;
            await RegisterAsync(api, scope, "victim", "user", null);
            var email = scope.Email("victim");
            const string newPassword = "Brand-New#2026"; // pragma: allowlist secret

            // Tokens the old PHP build would have accepted: the address, a base64 of address and time, an empty string.
            foreach (var forged in new[] { email, Convert.ToBase64String(Encoding.UTF8.GetBytes(email + "|" + DateTimeOffset.UtcNow.ToUnixTimeSeconds())), "0", new string('a', 43) })
            {
                var reply = await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset/confirm", null, new { email, password = newPassword, verificationToken = forged });
                Assert.True(reply.Status == HttpStatusCode.Unauthorized, $"forged reset token answered {(int)reply.Status}: {reply.Body}");
            }

            Assert.Equal(HttpStatusCode.Accepted, (await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset", null, new { email })).Status);
            await SetKnownCodeAsync(settings, email, "246810");
            var verified = await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset/verify", null, new { email, otp = "246810" });
            Assert.Equal(HttpStatusCode.OK, verified.Status);
            string token;
            using (var json = JsonDocument.Parse(verified.Body)) token = json.RootElement.GetProperty("verificationToken").GetString()!;

            // The token belongs to this address only.
            Assert.Equal(HttpStatusCode.Unauthorized, (await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset/confirm", null, new { email = scope.Email("someone-else"), password = newPassword, verificationToken = token })).Status);
            Assert.Equal(HttpStatusCode.NoContent, (await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset/confirm", null, new { email, password = newPassword, verificationToken = token })).Status);

            // The new password works, the old one no longer does, and the same token cannot be used a second time (NEW-12).
            Assert.Equal(HttpStatusCode.OK, (await Send(http, HttpMethod.Post, "/api/v1/auth/login", null, new { email, password = newPassword })).Status);
            Assert.Equal(HttpStatusCode.Unauthorized, (await Send(http, HttpMethod.Post, "/api/v1/auth/login", null, new { email, password = Password })).Status);
            Assert.Equal(HttpStatusCode.Unauthorized, (await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset/confirm", null, new { email, password = "Second-Use#2026", verificationToken = token })).Status); // pragma: allowlist secret
            Assert.Equal(HttpStatusCode.OK, (await Send(http, HttpMethod.Post, "/api/v1/auth/login", null, new { email, password = newPassword })).Status);
            Assert.DoesNotContain("\"LogLevel\":\"Error\"", api.Output);
        }
        finally
        {
            await CleanResetsAsync(scope);
        }
    }

    // ---- SEC-06: sign-in and reset rate policy -----------------------------------------------------------------------------------------------

    [Fact]
    public async Task Sec06_sign_in_is_limited_per_minute_and_the_reset_steps_per_hour()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "sec06a");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));

        // Sign-in, sign-up and the reset steps share one per-minute bucket: after three permits the fourth is 429, whichever route it is.
        var strict = new Dictionary<string, string>(settings) { ["RateLimiting__AuthPermitsPerMinute"] = "3" };
        using (var api = await RunningApi.StartAsync("Development", strict))
        {
            for (var i = 0; i < 3; i++)
                Assert.NotEqual(HttpStatusCode.TooManyRequests, (await Send(api.Client, HttpMethod.Post, "/api/v1/auth/login", null, new { email = scope.Email("nobody"), password = "wrong-password" })).Status);
            using var limited = await api.Client.PostAsJsonAsync("/api/v1/auth/login", new { email = scope.Email("nobody"), password = "wrong-password" });
            Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
            Assert.True(limited.Headers.RetryAfter is not null, "a 429 must say when to retry");
            Assert.Equal(HttpStatusCode.TooManyRequests, (await Send(api.Client, HttpMethod.Post, "/api/v1/auth/password-reset", null, new { email = scope.Email("nobody") })).Status);
        }

        // Reset requests, code checks and resets are also capped per hour.
        var hourly = new Dictionary<string, string>(settings) { ["RateLimiting__OtpPermitsPerHour"] = "3" };
        using (var api = await RunningApi.StartAsync("Development", hourly))
        {
            for (var i = 0; i < 3; i++)
                Assert.Equal(HttpStatusCode.Accepted, (await Send(api.Client, HttpMethod.Post, "/api/v1/auth/password-reset", null, new { email = scope.Email("nobody") })).Status);
            Assert.Equal(HttpStatusCode.TooManyRequests, (await Send(api.Client, HttpMethod.Post, "/api/v1/auth/password-reset", null, new { email = scope.Email("nobody") })).Status);
        }
    }

    [Fact]
    public async Task Sec06_a_code_dies_after_five_wrong_guesses_and_the_reset_is_limited_per_account()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "sec06b");
        try
        {
            var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
            using var api = await RunningApi.StartAsync("Development", settings);
            var http = api.Client;
            await RegisterAsync(api, scope, "guess", "user", null);
            var email = scope.Email("guess");

            Assert.Equal(HttpStatusCode.Accepted, (await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset", null, new { email })).Status);
            await SetKnownCodeAsync(settings, email, "135790");
            for (var i = 0; i < 5; i++)
                Assert.Equal(HttpStatusCode.BadRequest, (await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset/verify", null, new { email, otp = "000000" })).Status);

            // The right code is dead now: five wrong guesses spent the request.
            var dead = await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset/verify", null, new { email, otp = "135790" });
            Assert.NotEqual(HttpStatusCode.OK, dead.Status);
            Assert.DoesNotContain("verificationToken", dead.Body, StringComparison.Ordinal);

            // A second request right away makes no second code (cool-down per account), and the answer is the same as for an unknown address.
            var again = await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset", null, new { email });
            var unknown = await Send(http, HttpMethod.Post, "/api/v1/auth/password-reset", null, new { email = scope.Email("nobody") });
            Assert.Equal(unknown.Status, again.Status);
            await using var db = await database.OpenAsync();
            await using var count = new MySqlCommand("SELECT COUNT(*) FROM password_resets WHERE email = @e", db);
            count.Parameters.AddWithValue("@e", email);
            Assert.Equal(1L, Convert.ToInt64(await count.ExecuteScalarAsync()));
        }
        finally
        {
            await CleanResetsAsync(scope);
        }
    }

    // ---- SEC-07: retired mail route ------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task Sec07_the_retired_mail_routes_answer_404_and_send_no_mail()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "sec07");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
        using var api = await RunningApi.StartAsync("Development", settings);
        var http = api.Client;
        var body = new { to = scope.Email("target"), email = scope.Email("target"), subject = "SEC-07 probe", message = "SEC-07 probe" };

        foreach (var action in new[] { "send-confirm-email", "get-users", "get-employers" })
            foreach (var method in new[] { HttpMethod.Get, HttpMethod.Post })
                Assert.True((await Send(http, method, "/index.php?action=" + action, null, method == HttpMethod.Post ? body : null)).Status == HttpStatusCode.NotFound, $"{method} ?action={action} did not answer 404\n{api.Output}");

        foreach (var path in new[] { "/api/v1/send-confirm-email", "/api/v1/send-mail", "/api/v1/mail", "/send-mail.php" })
            Assert.Equal(HttpStatusCode.NotFound, (await Send(http, HttpMethod.Post, path, null, body)).Status);

        // The mail transport logs every message it is given (no SMTP host in this run): none of the probes reached it.
        await Task.Delay(1500);
        Assert.DoesNotContain("SEC-07 probe", api.Output, StringComparison.Ordinal);
        Assert.DoesNotContain("development mail", api.Output, StringComparison.Ordinal);
        Assert.DoesNotContain("e-mail not sent", api.Output, StringComparison.Ordinal);
    }

    // ---- SEC-05: public job visibility ----------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task Sec05_the_public_list_and_detail_show_only_active_jobs_that_are_not_deleted_or_expired()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "sec05");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
        var adminPassword = await CreateAdminAsync(scope, settings);
        using var api = await RunningApi.StartAsync("Development", settings);
        var http = api.Client;
        await RegisterAsync(api, scope, "employer", "employer", "SEC-05 Co");
        var employer = await LoginAsync(api, scope.Email("employer"), Password);
        var admin = await LoginAsync(api, scope.Email("admin"), adminPassword);
        var tag = "Sec05" + scope.Token;

        async Task<int> PostJobAsync(string name)
        {
            var reply = await Send(http, HttpMethod.Post, "/api/v1/employer/jobs", employer, new
            {
                title = $"{tag} {name}", description = "Visibility fixture.", location = "Hà Nội", workType = "Full-time", level = "Junior",
                categoryId = 1, quantity = 1, deadline = DateTime.UtcNow.AddDays(30).ToString("yyyy-MM-dd"), salaryMin = 10_000_000, salaryMax = 20_000_000,
            });
            Assert.True(reply.Status == HttpStatusCode.Created, $"POST /employer/jobs {name}: {(int)reply.Status} {reply.Body}");
            using var json = JsonDocument.Parse(reply.Body);
            return json.RootElement.GetProperty("id").GetInt32();
        }

        async Task AssertVisibleAsync(int id, bool visible, string why)
        {
            var list = await Send(http, HttpMethod.Get, $"/api/v1/jobs?keyword={tag}&pageSize=50", null);
            Assert.Equal(HttpStatusCode.OK, list.Status);
            using var json = JsonDocument.Parse(list.Body);
            var inList = json.RootElement.GetProperty("items").EnumerateArray().Any(j => j.GetProperty("id").GetInt32() == id);
            Assert.True(inList == visible, $"{why}: job {id} in the public list = {inList}, expected {visible}");
            var detail = await Send(http, HttpMethod.Get, $"/api/v1/jobs/{id}", null);
            Assert.True(detail.Status == (visible ? HttpStatusCode.OK : HttpStatusCode.NotFound), $"{why}: GET /jobs/{id} answered {(int)detail.Status}");
        }

        async Task SqlAsync(string sql, int id)
        {
            await using var db = await database.OpenAsync();
            await using var cmd = new MySqlCommand(sql, db);
            cmd.Parameters.AddWithValue("@id", id);
            Assert.Equal(1, await cmd.ExecuteNonQueryAsync());
        }

        var pending = await PostJobAsync("pending");
        await AssertVisibleAsync(pending, false, "pending (not yet approved)");

        Assert.True((int)(await Send(http, HttpMethod.Post, $"/api/v1/admin/jobs/{pending}/approve", admin)).Status is >= 200 and < 300);
        await AssertVisibleAsync(pending, true, "approved");

        Assert.True((int)(await Send(http, HttpMethod.Post, $"/api/v1/employer/jobs/{pending}/close", employer)).Status is >= 200 and < 300);
        await AssertVisibleAsync(pending, false, "closed by the employer");

        var expired = await PostJobAsync("expired");
        Assert.True((int)(await Send(http, HttpMethod.Post, $"/api/v1/admin/jobs/{expired}/approve", admin)).Status is >= 200 and < 300);
        await AssertVisibleAsync(expired, true, "approved before its deadline");
        await SqlAsync("UPDATE jobs SET deadline = DATE_SUB(UTC_DATE(), INTERVAL 3 DAY) WHERE id = @id", expired);
        var listAfter = await Send(http, HttpMethod.Get, $"/api/v1/jobs?keyword={tag}&pageSize=50", null);
        using (var json = JsonDocument.Parse(listAfter.Body))
            Assert.DoesNotContain(json.RootElement.GetProperty("items").EnumerateArray(), j => j.GetProperty("id").GetInt32() == expired); // past its deadline

        var removed = await PostJobAsync("soft-deleted");
        Assert.True((int)(await Send(http, HttpMethod.Post, $"/api/v1/admin/jobs/{removed}/approve", admin)).Status is >= 200 and < 300);
        await AssertVisibleAsync(removed, true, "approved");
        await SqlAsync("UPDATE jobs SET deleted_at = UTC_TIMESTAMP() WHERE id = @id", removed); // status is still 'active'
        await AssertVisibleAsync(removed, false, "soft-deleted while still marked active");

        // Nothing about the hidden jobs leaks through the legacy adapter either.
        Assert.Equal(HttpStatusCode.NotFound, (await Send(http, HttpMethod.Get, $"/index.php?action=get-job&id={removed}", null)).Status);
        Assert.DoesNotContain("\"LogLevel\":\"Error\"", api.Output);
    }

    // ---- SEC-08: role permissions ----------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task Sec08_an_employer_cannot_apply_or_save_and_a_seeker_cannot_use_employer_or_admin_routes()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "sec08");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
        using var api = await RunningApi.StartAsync("Development", settings);
        var http = api.Client;
        await RegisterAsync(api, scope, "seeker", "user", null);
        await RegisterAsync(api, scope, "employer", "employer", "SEC-08 Co");
        var seeker = await LoginAsync(api, scope.Email("seeker"), Password);
        var employer = await LoginAsync(api, scope.Email("employer"), Password);

        var jobs = await Send(http, HttpMethod.Get, "/api/v1/jobs?pageSize=1", null);
        int jobId;
        using (var json = JsonDocument.Parse(jobs.Body)) jobId = json.RootElement.GetProperty("items")[0].GetProperty("id").GetInt32();

        var asEmployer = new (HttpMethod Method, string Path)[]
        {
            (HttpMethod.Post, $"/api/v1/jobs/{jobId}/applications"), (HttpMethod.Put, $"/api/v1/me/saved-jobs/{jobId}"), (HttpMethod.Delete, $"/api/v1/me/saved-jobs/{jobId}"),
            (HttpMethod.Get, "/api/v1/me/saved-jobs"), (HttpMethod.Get, "/api/v1/me/applications"), (HttpMethod.Get, "/api/v1/me/recommended-jobs"), (HttpMethod.Get, "/api/v1/me/profile"),
            (HttpMethod.Get, "/api/v1/admin/stats"), (HttpMethod.Get, "/api/v1/admin/users"),
        };
        foreach (var (method, path) in asEmployer)
            Assert.True((await Send(http, method, path, employer)).Status == HttpStatusCode.Forbidden, $"employer {method} {path} did not answer 403\n{api.Output}");

        var asSeeker = new (HttpMethod Method, string Path)[]
        {
            (HttpMethod.Get, "/api/v1/employer/company"), (HttpMethod.Get, "/api/v1/employer/summary"), (HttpMethod.Get, "/api/v1/employer/jobs"), (HttpMethod.Post, "/api/v1/employer/jobs"),
            (HttpMethod.Get, "/api/v1/employer/applications"), (HttpMethod.Get, $"/api/v1/employer/jobs/{jobId}/applications"), (HttpMethod.Post, $"/api/v1/employer/jobs/{jobId}/close"),
            (HttpMethod.Get, "/api/v1/admin/stats"), (HttpMethod.Get, "/api/v1/admin/users"), (HttpMethod.Post, $"/api/v1/admin/jobs/{jobId}/approve"),
        };
        foreach (var (method, path) in asSeeker)
            Assert.True((await Send(http, method, path, seeker, method == HttpMethod.Post ? new { } : null)).Status == HttpStatusCode.Forbidden, $"seeker {method} {path} did not answer 403\n{api.Output}");

        Assert.DoesNotContain("\"LogLevel\":\"Error\"", api.Output);
    }

    // ---- helpers -------------------------------------------------------------------------------------------------------------------------------

    private sealed record Reply(HttpStatusCode Status, string Body);

    private static async Task<Reply> Send(HttpClient http, HttpMethod method, string path, string? token, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body is not null) request.Content = JsonContent.Create(body);
        using var response = await http.SendAsync(request);
        return new Reply(response.StatusCode, await response.Content.ReadAsStringAsync());
    }

    private static async Task<string> CreateAdminAsync(TestScope scope, Dictionary<string, string> settings)
    {
        var created = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", scope.Email("admin"), "--name", "P0 admin"]);
        Assert.True(created.ExitCode == 0 && !created.TimedOut, "admin create failed:\n" + created.Output);
        const string marker = "Password (shown once, stored nowhere else): ";
        return created.Output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(marker, StringComparison.Ordinal))[marker.Length..];
    }

    private static async Task RegisterAsync(RunningApi api, TestScope scope, string who, string role, string? company)
    {
        var reply = await Send(api.Client, HttpMethod.Post, "/api/v1/auth/register", null, new
        {
            fullName = "P0 " + who, email = scope.Email(who), password = Password, role, company, industry = "Công nghệ thông tin", acceptTerms = true,
        });
        Assert.True(reply.Status == HttpStatusCode.Created, $"register {who}: {(int)reply.Status} {reply.Body}\n{api.Output}");
    }

    private static async Task<string> LoginAsync(RunningApi api, string email, string password)
    {
        var reply = await Send(api.Client, HttpMethod.Post, "/api/v1/auth/login", null, new { email, password });
        Assert.True(reply.Status == HttpStatusCode.OK, $"login {email}: {(int)reply.Status} {reply.Body}");
        using var json = JsonDocument.Parse(reply.Body);
        return json.RootElement.GetProperty("accessToken").GetString()!;
    }

    /// <summary>Replaces the newest open code of <paramref name="email"/> with the keyed hash of a code the test knows (the real one is only in the e-mail).</summary>
    private async Task SetKnownCodeAsync(Dictionary<string, string> settings, string email, string code)
    {
        var key = Convert.FromBase64String(settings["Security__HashKey"]);
        var hash = Convert.ToHexStringLower(HMACSHA256.HashData(key, Encoding.UTF8.GetBytes("password-reset-otp\n" + email.ToLowerInvariant() + "\n" + code)));
        await using var db = await database.OpenAsync();
        await using var cmd = new MySqlCommand("UPDATE password_resets SET otp_hash = @h WHERE email = @e AND used_at IS NULL AND verified_at IS NULL ORDER BY id DESC LIMIT 1", db);
        cmd.Parameters.AddWithValue("@h", hash);
        cmd.Parameters.AddWithValue("@e", email);
        Assert.Equal(1, await cmd.ExecuteNonQueryAsync());
    }

    private async Task CleanResetsAsync(TestScope scope)
    {
        await using var db = await database.OpenAsync();
        await using var cmd = new MySqlCommand("DELETE FROM password_resets WHERE email LIKE @p", db);
        cmd.Parameters.AddWithValue("@p", $"%-{scope.Token}-%@example.com");
        await cmd.ExecuteNonQueryAsync();
    }
}
