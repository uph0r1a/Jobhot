using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// NEW-126 / NEW-127 on the real stack (EF Core + MariaDB): the badge, the moderation queue and the withdrawal on a company change.
/// Returns early when <c>JOBHOT_TEST_DB</c> is unset.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class EmployerVerificationTests(DatabaseFixture database)
{
    private static readonly string Password = "Aa1#" + Guid.NewGuid().ToString("N"); // pragma: allowlist secret (made per run)

    [Fact]
    public async Task Verification_publishes_clean_postings_and_is_withdrawn_by_a_company_change()
    {
        if (!database.Available) return;

        await using var scope = new TestScope(database, "new126");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));

        var made = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", scope.Email("admin"), "--name", "NEW-126 admin"]);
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
            Assert.True(response.StatusCode == expected, $"{method} {path}: {(int)response.StatusCode} {text}");
            return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
        }

        async Task<string> Login(string email, string password) =>
            (await Send(HttpMethod.Post, "/auth/login", null, new { email, password }, HttpStatusCode.OK)).GetProperty("accessToken").GetString()!;

        await Send(HttpMethod.Post, "/auth/register", null, new { fullName = "NEW-126 HR", email = scope.Email("employer"), password = Password, role = "employer", company = "NEW-126 Co", acceptTerms = true }, HttpStatusCode.Created);
        var employer = await Login(scope.Email("employer"), Password);
        var admin = await Login(scope.Email("admin"), adminPassword);

        var job = new { title = "Kỹ sư", description = "Phát triển API", location = "Hà Nội", workType = "Full-time", level = "Nhân viên", deadline = "2099-01-01", quantity = 1 };
        async Task<(int Id, string Status)> Post(object body)
        {
            var created = await Send(HttpMethod.Post, "/employer/jobs", employer, body, HttpStatusCode.Created);
            return (created.GetProperty("id").GetInt32(), created.GetProperty("status").GetString()!);
        }

        Assert.Equal("pending", (await Post(job)).Status);

        var users = await Send(HttpMethod.Get, "/admin/users?search=" + Uri.EscapeDataString(scope.Email("employer")), admin, null, HttpStatusCode.OK);
        var userId = users.GetProperty("items")[0].GetProperty("id").GetInt32();
        await Send(HttpMethod.Put, $"/admin/users/{userId}/verification", admin, new { verified = true, company = "NEW-126 Co" }, HttpStatusCode.NoContent);

        var live = await Post(job);
        Assert.Equal("active", live.Status);
        var publicJob = await Send(HttpMethod.Get, $"/jobs/{live.Id}", null, null, HttpStatusCode.OK);
        Assert.True(publicJob.GetProperty("job").GetProperty("companyVerified").GetBoolean());

        Assert.Equal("pending", (await Post(new { job.title, description = "Đặt cọc 500k khi nhận việc", job.location, job.workType, job.level, job.deadline, job.quantity })).Status);

        await Send(HttpMethod.Put, "/employer/company", employer, new { company = "NEW-126 Co", taxCode = "0312345678" }, HttpStatusCode.OK);
        publicJob = await Send(HttpMethod.Get, $"/jobs/{live.Id}", null, null, HttpStatusCode.OK);
        Assert.False(publicJob.GetProperty("job").GetProperty("companyVerified").GetBoolean());

        var edited = await Send(HttpMethod.Put, $"/employer/jobs/{live.Id}", employer, new { job.title, description = "Nội dung mới", job.location, job.workType, job.level, job.deadline, job.quantity }, HttpStatusCode.OK);
        Assert.Equal("pending", edited.GetProperty("status").GetString());
    }
}
