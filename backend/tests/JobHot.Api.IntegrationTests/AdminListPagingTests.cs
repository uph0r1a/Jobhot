using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// BUG-33 on the real stack: the administrator's user and posting lists page, sort, search and filter in the database, with more rows than
/// one page, and report the total of everything that matches. <c>AdminListQueryTests</c> covers the queries themselves.
/// Returns early when <c>JOBHOT_TEST_DB</c> is unset.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class AdminListPagingTests(DatabaseFixture database)
{
    private const int Seekers = 23;
    private const int Employers = 2;
    private const int Live = 23;
    private const int Archived = 2;
    private const int PageSize = 10;

    [Fact]
    public async Task Users_and_jobs_are_paged_sorted_and_filtered_by_the_server()
    {
        if (!database.Available) return;

        await using var scope = new TestScope(database, "bug33");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
        // In names and titles only, never in an e-mail address, so a search for it finds exactly the rows seeded here.
        var person = "Phantrang " + scope.Token;
        var posting = "Tintrang " + scope.Token;
        await SeedAsync(scope, person, posting);

        var created = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", scope.Email("admin"), "--name", "BUG-33 admin"]);
        Assert.True(created.ExitCode == 0 && !created.TimedOut, "admin create failed:\n" + created.Output);
        const string marker = "Password (shown once, stored nowhere else): ";
        var password = created.Output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(marker, StringComparison.Ordinal))[marker.Length..];

        using var api = await RunningApi.StartAsync("Development", settings);
        using var login = await api.Client.PostAsJsonAsync("/api/v1/auth/login", new { email = scope.Email("admin"), password });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var token = JsonDocument.Parse(await login.Content.ReadAsStringAsync()).RootElement.GetProperty("accessToken").GetString()!;

        async Task<(int Total, string[] Values)> List(string path, string field)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, "/api/v1/admin" + path);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await api.Client.SendAsync(request);
            var text = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == HttpStatusCode.OK, $"GET {path}: {(int)response.StatusCode} {text}\n--- API output ---\n{api.Output}");
            using var body = JsonDocument.Parse(text);
            return (body.RootElement.GetProperty("total").GetInt32(), [.. body.RootElement.GetProperty("items").EnumerateArray().Select(i => i.GetProperty(field).GetString()!)]);
        }

        // Every page in turn: each at most one page long, the right total on all of them, and together exactly the expected rows in order.
        async Task Pages(string query, string field, params string[] expected)
        {
            var seen = new List<string>();
            for (var page = 1; page <= (expected.Length + PageSize - 1) / PageSize; page++)
            {
                var (total, values) = await List($"{query}&page={page}&pageSize={PageSize}", field);
                Assert.True(total == expected.Length, $"{query} page {page}: total {total}, expected {expected.Length}");
                Assert.True(values.Length == Math.Min(PageSize, expected.Length - seen.Count), $"{query} page {page}: {values.Length} rows");
                seen.AddRange(values);
            }

            Assert.Equal(expected, seen);
            var (totalPast, past) = await List($"{query}&page=99&pageSize={PageSize}", field);
            Assert.Equal(expected.Length, totalPast);
            Assert.Empty(past);
        }

        // ---- users: names 01…25, of which the last two are employers; every fifth seeker is suspended ----
        var everyone = Enumerable.Range(1, Seekers + Employers).Select(i => $"{person} {i:D2}").ToArray();
        var seekers = everyone[..Seekers];
        var suspended = seekers.Where((_, index) => (index + 1) % 5 == 0).ToArray();
        var users = $"/users?search={Uri.EscapeDataString(person)}";

        await Pages(users + "&sort=name", "fullName", everyone);
        await Pages(users + "&sort=-name", "fullName", [.. everyone.Reverse()]);
        // no sort: newest first, and the seed makes a higher number newer
        await Pages(users, "fullName", [.. everyone.Reverse()]);
        await Pages(users + "&sort=name&role=user", "fullName", seekers);
        await Pages(users + "&sort=name&role=employer", "fullName", everyone[Seekers..]);
        await Pages(users + "&sort=name&status=suspended", "fullName", suspended);
        await Pages(users + "&sort=name&role=employer&status=suspended", "fullName");
        // a wildcard typed into the search box is only a character
        await Pages($"/users?search={Uri.EscapeDataString(person + "%")}&sort=name", "fullName");

        // ---- jobs: titles 01…23 live (odd numbers pending, even active) and two archived ----
        var live = Enumerable.Range(1, Live).Select(i => $"{posting} {i:D2}").ToArray();
        var archived = Enumerable.Range(Live + 1, Archived).Select(i => $"{posting} {i:D2}").ToArray();
        var pending = live.Where((_, index) => (index + 1) % 2 == 1).ToArray();
        var jobs = $"/jobs?search={Uri.EscapeDataString(posting)}";

        await Pages(jobs + "&sort=title", "title", live);
        await Pages(jobs + "&sort=-title", "title", [.. live.Reverse()]);
        await Pages(jobs, "title", [.. live.Reverse()]);
        await Pages(jobs + "&sort=title&status=pending", "title", pending);
        await Pages(jobs + "&sort=title&status=active", "title", [.. live.Except(pending)]);
        await Pages(jobs + "&sort=title&status=archived", "title", archived);
    }

    /// <summary>Written straight to the tables: registering this many accounts over HTTP would meet the rate limit.</summary>
    private async Task SeedAsync(TestScope scope, string person, string posting)
    {
        await using var db = await database.OpenAsync();

        async Task<long> Insert(string sql, params (string Name, object? Value)[] values)
        {
            await using var command = new MySqlCommand(sql, db);
            foreach (var (name, value) in values) command.Parameters.AddWithValue(name, value);
            await command.ExecuteNonQueryAsync();
            return command.LastInsertedId;
        }

        var start = new DateTime(2020, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var firstEmployer = 0L;
        // Inserted out of order (7 steps through all 25), so neither the ids nor the insert order can pass for the sort.
        for (var step = 0; step < Seekers + Employers; step++)
        {
            var i = step * 7 % (Seekers + Employers) + 1;
            var employer = i > Seekers;
            var id = await Insert(
                "INSERT INTO users (full_name, email, password, role, status, created_at) VALUES (@name, @email, 'not-a-hash', @role, @status, @created)",
                ("@name", $"{person} {i:D2}"), ("@email", scope.Email($"u{i}")), ("@role", employer ? "employer" : "user"),
                ("@status", !employer && i % 5 == 0 ? "suspended" : "active"), ("@created", start.AddDays(i)));
            if (employer && firstEmployer == 0) firstEmployer = id;
        }

        // Owned by one of the seeded employers, so the scope removes them with the account.
        var company = await Insert("INSERT INTO employers (user_id, name) VALUES (@user, @name)", ("@user", firstEmployer), ("@name", "BUG-33 " + scope.Token));
        for (var step = 0; step < Live + Archived; step++)
        {
            var i = step * 7 % (Live + Archived) + 1;
            await Insert(
                "INSERT INTO jobs (title, company, company_id, location, work_type, level, status, created_at, deleted_at) " +
                "VALUES (@title, 'BUG-33 company', @company, 'Hà Nội', 'Full-time', 'Nhân viên', @status, @created, @deleted)",
                ("@title", $"{posting} {i:D2}"), ("@company", company), ("@status", i % 2 == 1 ? "pending" : "active"),
                ("@created", start.AddDays(i)), ("@deleted", i > Live ? start.AddDays(100) : null));
        }
    }
}
