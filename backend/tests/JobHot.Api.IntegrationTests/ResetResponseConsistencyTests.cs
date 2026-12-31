using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// NEW-11: asking for a password reset tells an outsider nothing about whether the address has an account. The real API and MariaDB, with a mail
/// server that stalls: the same status and body in about the same time, never a 500, and the mail goes out afterwards from the queue.
/// Returns early without <c>JOBHOT_TEST_DB</c>, like the rest of the suite.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class ResetResponseConsistencyTests(DatabaseFixture database)
{
    private const int Samples = 5;

    private sealed record Reply(HttpStatusCode Status, string Body, double Milliseconds);

    [Fact]
    public async Task Known_and_unknown_addresses_get_the_same_answer_while_mail_is_stalled()
    {
        if (!database.Available) return;

        await using var scope = new TestScope(database, "new11");
        using var mail = new HeldMailServer();
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
        settings["Email__Smtp__Host"] = "127.0.0.1";
        settings["Email__Smtp__Port"] = mail.Port.ToString(System.Globalization.CultureInfo.InvariantCulture);
        settings["Email__Smtp__EnableSsl"] = "false";
        settings["Email__Smtp__User"] = string.Empty;
        settings["RateLimiting__OtpPermitsPerHour"] = "1000";

        // One more than measured: the first pair only warms up the route.
        var known = Enumerable.Range(0, Samples + 1).Select(i => scope.Email("known" + i)).ToArray();
        var unknown = Enumerable.Range(0, Samples + 1).Select(i => scope.Email("unknown" + i)).ToArray();

        using var api = await RunningApi.StartAsync("Development", settings);
        try
        {
            foreach (var email in known)
            {
                using var created = await api.Client.PostAsJsonAsync("/api/v1/auth/register",
                    new { fullName = "NEW-11 person", email, password = "New11-Test#2026", role = "user", acceptTerms = true }); // pragma: allowlist secret
                Assert.True(created.StatusCode == HttpStatusCode.Created, $"register: {(int)created.StatusCode}\n{api.Output}");
            }

            // Let the sign-up mail drain, so that what arrives later is the reset mail.
            await WaitAsync(() => known.All(email => mail.CountFor(email) > 0), "sign-up mail", api);
            await Task.Delay(TimeSpan.FromSeconds(2));
            var before = known.ToDictionary(email => email, mail.CountFor);

            mail.Hold();
            var withAccount = new List<Reply>();
            var without = new List<Reply>();
            for (var i = 0; i <= Samples; i++)
            {
                // Alternate which goes first, so a drifting machine favours neither side.
                if (i % 2 == 0) withAccount.Add(await AskAsync(api, known[i]));
                without.Add(await AskAsync(api, unknown[i]));
                if (i % 2 != 0) withAccount.Add(await AskAsync(api, known[i]));
            }

            var all = withAccount.Concat(without).ToArray();
            Assert.All(all, reply => Assert.Equal(HttpStatusCode.Accepted, reply.Status));
            Assert.Single(all.Select(reply => reply.Body).Distinct());
            Assert.All(all.Skip(1), reply => Assert.True(reply.Milliseconds < 5000, $"an answer took {reply.Milliseconds:F0} ms\n{api.Output}"));
            var difference = Math.Abs(Median(withAccount) - Median(without));
            Assert.True(difference < 500, $"medians differ by {difference:F0} ms");
            Assert.All(known, email => Assert.Equal(before[email], mail.CountFor(email)));

            mail.Release();
            await WaitAsync(() => known.All(email => mail.CountFor(email) > before[email]), "reset mail", api);
            Assert.All(unknown, email => Assert.Equal(0, mail.CountFor(email)));
        }
        finally
        {
            mail.Release();
            await using var db = await database.OpenAsync();
            await using var delete = new MySqlCommand("DELETE FROM password_resets WHERE email LIKE @p", db);
            delete.Parameters.AddWithValue("@p", $"new11-{scope.Token}-%@example.com");
            await delete.ExecuteNonQueryAsync();
        }
    }

    private static double Median(IReadOnlyList<Reply> replies) => replies.Skip(1).Select(r => r.Milliseconds).Order().ElementAt(Samples / 2);

    private static async Task<Reply> AskAsync(RunningApi api, string email)
    {
        var clock = Stopwatch.StartNew();
        using var response = await api.Client.PostAsJsonAsync("/api/v1/auth/password-reset", new { email });
        var body = await response.Content.ReadAsStringAsync();
        return new Reply(response.StatusCode, body, clock.Elapsed.TotalMilliseconds);
    }

    private static async Task WaitAsync(Func<bool> done, string what, RunningApi api)
    {
        var until = DateTime.UtcNow + TimeSpan.FromSeconds(60);
        while (!done())
        {
            Assert.True(DateTime.UtcNow < until, $"the {what} did not arrive\n{api.Output}");
            await Task.Delay(100);
        }
    }
}
