using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// NEW-12: an e-mailed code and the token it buys each work once, also when several requests arrive together. The real API and MariaDB, so the
/// conditional updates are what is tested. Reusing the token one request after another is also in <c>P0SecurityTests</c>.
/// Returns early without <c>JOBHOT_TEST_DB</c>, like the rest of the suite.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class ResetSingleUseTests(DatabaseFixture database)
{
    private const int Together = 8;
    private const string Code = "135790";

    private sealed record Reply(HttpStatusCode Status, string Body);

    [Fact]
    public async Task A_code_and_its_token_each_work_once_even_when_requests_race()
    {
        if (!database.Available) return;

        await using var scope = new TestScope(database, "new12");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
        settings["RateLimiting__OtpPermitsPerHour"] = "1000";
        var email = scope.Email("person");

        using var api = await RunningApi.StartAsync("Development", settings);
        try
        {
            var registered = await PostAsync(api, "register", new { fullName = "NEW-12 person", email, password = "Old-New12#2026", role = "user", acceptTerms = true }); // pragma: allowlist secret
            Assert.True(registered.Status == HttpStatusCode.Created, $"register: {(int)registered.Status} {registered.Body}\n{api.Output}");
            Assert.Equal(HttpStatusCode.Accepted, (await PostAsync(api, "password-reset", new { email })).Status);
            await SetKnownCodeAsync(settings["Security__HashKey"], email);

            // The same code, several times at once: one token comes out.
            var verified = await Task.WhenAll(Enumerable.Range(0, Together).Select(_ => PostAsync(api, "password-reset/verify", new { email, otp = Code })));
            var winner = Assert.Single(verified, reply => reply.Status == HttpStatusCode.OK);
            Assert.All(verified, reply => Assert.True((int)reply.Status < 500, $"{(int)reply.Status} {reply.Body}\n{api.Output}"));
            string token;
            using (var json = JsonDocument.Parse(winner.Body)) token = json.RootElement.GetProperty("verificationToken").GetString()!;

            // The same token, several passwords at once: one is set.
            var passwords = Enumerable.Range(0, Together).Select(i => $"Race-{i}-New12#2026").ToArray();
            var confirmed = await Task.WhenAll(passwords.Select(password => PostAsync(api, "password-reset/confirm", new { email, password, verificationToken = token })));
            Assert.Single(confirmed, reply => reply.Status == HttpStatusCode.NoContent);
            Assert.All(confirmed.Where(reply => reply.Status != HttpStatusCode.NoContent), reply => Assert.Equal(HttpStatusCode.Unauthorized, reply.Status));

            // The second use, after the fact: neither the token nor the code.
            var again = await PostAsync(api, "password-reset/confirm", new { email, password = "Later-New12#2026", verificationToken = token }); // pragma: allowlist secret
            Assert.Equal(HttpStatusCode.Unauthorized, again.Status);
            var codeAgain = await PostAsync(api, "password-reset/verify", new { email, otp = Code });
            Assert.True(codeAgain.Status != HttpStatusCode.OK && (int)codeAgain.Status < 500, $"{(int)codeAgain.Status} {codeAgain.Body}");

            // Only the winning password signs in.
            for (var i = 0; i < Together; i++)
            {
                var login = await PostAsync(api, "login", new { email, password = passwords[i] });
                Assert.Equal(confirmed[i].Status == HttpStatusCode.NoContent ? HttpStatusCode.OK : HttpStatusCode.Unauthorized, login.Status);
            }
        }
        finally
        {
            await using var db = await database.OpenAsync();
            await using var delete = new MySqlCommand("DELETE FROM password_resets WHERE email = @e", db);
            delete.Parameters.AddWithValue("@e", email);
            await delete.ExecuteNonQueryAsync();
        }
    }

    private static async Task<Reply> PostAsync(RunningApi api, string route, object body)
    {
        using var response = await api.Client.PostAsJsonAsync("/api/v1/auth/" + route, body);
        return new Reply(response.StatusCode, await response.Content.ReadAsStringAsync());
    }

    /// <summary>The mailed code is not stored in the clear, so the test writes the hash of one it knows (as <c>P0SecurityTests</c> does).</summary>
    private async Task SetKnownCodeAsync(string hashKey, string email)
    {
        var data = Encoding.UTF8.GetBytes("password-reset-otp\n" + email.ToLowerInvariant() + "\n" + Code);
        var hash = Convert.ToHexStringLower(HMACSHA256.HashData(Convert.FromBase64String(hashKey), data));
        await using var db = await database.OpenAsync();
        await using var update = new MySqlCommand("UPDATE password_resets SET otp_hash = @h WHERE email = @e AND used_at IS NULL AND verified_at IS NULL", db);
        update.Parameters.AddWithValue("@h", hash);
        update.Parameters.AddWithValue("@e", email);
        Assert.Equal(1, await update.ExecuteNonQueryAsync());
    }
}
