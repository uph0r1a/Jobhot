using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// FEAT-09 and FEAT-27 on the real stack (EF Core + MariaDB): the logo reaches the company's postings and is served, and an
/// administrator cannot decide on text they have not seen. Returns early when <c>JOBHOT_TEST_DB</c> is unset.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class CompanyLogoAndVersionTests(DatabaseFixture database)
{
    private static readonly string Password = "Aa1#" + Guid.NewGuid().ToString("N"); // pragma: allowlist secret (made per run)

    [Fact]
    public async Task Logo_is_published_and_a_stale_decision_is_refused()
    {
        if (!database.Available) return;

        await using var scope = new TestScope(database, "feat09");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));

        var made = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", scope.Email("admin"), "--name", "FEAT-09 admin"]);
        Assert.True(made.ExitCode == 0 && !made.TimedOut, made.Output);
        const string marker = "Password (shown once, stored nowhere else): ";
        var adminPassword = made.Output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(marker, StringComparison.Ordinal))[marker.Length..];

        using var api = await RunningApi.StartAsync("Development", settings);
        var http = api.Client;

        async Task<JsonElement> Send(HttpMethod method, string path, string? token, HttpContent? content, HttpStatusCode expected)
        {
            using var request = new HttpRequestMessage(method, "/api/v1" + path) { Content = content };
            if (token is not null) request.Headers.Authorization = new("Bearer", token);
            using var response = await http.SendAsync(request);
            var text = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"{method} {path}: {(int)response.StatusCode} {text}");
            return response.Content.Headers.ContentType?.MediaType?.Contains("json") == true ? JsonSerializer.Deserialize<JsonElement>(text) : default;
        }

        async Task<string> Login(string email, string password) =>
            (await Send(HttpMethod.Post, "/auth/login", null, JsonContent.Create(new { email, password }), HttpStatusCode.OK)).GetProperty("accessToken").GetString()!;

        await Send(HttpMethod.Post, "/auth/register", null, JsonContent.Create(new { fullName = "FEAT-09 HR", email = scope.Email("employer"), password = Password, role = "employer", company = "FEAT-09 Co", acceptTerms = true }), HttpStatusCode.Created);
        var employer = await Login(scope.Email("employer"), Password);
        var admin = await Login(scope.Email("admin"), adminPassword);

        var job = new { title = "Kỹ sư", description = "Phát triển API", location = "Hà Nội", workType = "Full-time", level = "Nhân viên", deadline = "2099-01-01", quantity = 1 };
        var jobId = (await Send(HttpMethod.Post, "/employer/jobs", employer, JsonContent.Create(job), HttpStatusCode.Created)).GetProperty("id").GetInt32();

        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, .. new byte[64]];
        using var form = new MultipartFormDataContent { { new ByteArrayContent(png), "file", "logo.png" } };
        var logo = (await Send(HttpMethod.Put, "/employer/company/logo", employer, form, HttpStatusCode.OK)).GetProperty("logo").GetString()!;
        await Send(HttpMethod.Get, logo["/api/v1".Length..], null, null, HttpStatusCode.OK);

        async Task<JsonElement> Listed() =>
            (await Send(HttpMethod.Get, "/admin/jobs?status=pending&pageSize=50&search=FEAT-09", admin, null, HttpStatusCode.OK))
                .GetProperty("items").EnumerateArray().First(j => j.GetProperty("id").GetInt32() == jobId);

        var seen = (await Listed()).GetProperty("version").GetString();
        await Send(HttpMethod.Put, $"/employer/jobs/{jobId}", employer, JsonContent.Create(new { job.title, description = "Nội dung đã đổi", job.location, job.workType, job.level, job.deadline, job.quantity }), HttpStatusCode.OK);
        await Send(HttpMethod.Post, $"/admin/jobs/{jobId}/approve?version={seen}", admin, null, HttpStatusCode.Conflict);
        await Send(HttpMethod.Post, $"/admin/jobs/{jobId}/approve?version={(await Listed()).GetProperty("version").GetString()}", admin, null, HttpStatusCode.NoContent);

        var published = await Send(HttpMethod.Get, $"/jobs/{jobId}", null, null, HttpStatusCode.OK);
        Assert.Equal(logo, published.GetProperty("job").GetProperty("logo").GetString());

        await Send(HttpMethod.Delete, "/employer/company/logo", employer, null, HttpStatusCode.NoContent);
        published = await Send(HttpMethod.Get, $"/jobs/{jobId}", null, null, HttpStatusCode.OK);
        Assert.Equal(JsonValueKind.Null, published.GetProperty("job").GetProperty("logo").ValueKind);
    }
}
