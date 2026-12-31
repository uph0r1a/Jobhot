using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// FEAT-02 and NEW-228 on the real stack (EF Core + MariaDB): search, sort, note, bulk change, e-mail, and the CV disappearing for
/// the employer on withdrawal. Returns early when <c>JOBHOT_TEST_DB</c> is unset.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class ApplicantManagementFlowTests(DatabaseFixture database)
{
    private static readonly string Password = "Aa1#" + Guid.NewGuid().ToString("N"); // pragma: allowlist secret (made per run)

    [Fact]
    public async Task Employer_manages_an_applicant_and_loses_the_cv_on_withdrawal()
    {
        if (!database.Available) return;

        await using var scope = new TestScope(database, "feat02");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
        var made = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", scope.Email("admin"), "--name", "FEAT-02 admin"]);
        Assert.True(made.ExitCode == 0 && !made.TimedOut, made.Output);
        const string marker = "Password (shown once, stored nowhere else): ";
        var adminPassword = made.Output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(marker, StringComparison.Ordinal))[marker.Length..];

        using var api = await RunningApi.StartAsync("Development", settings);

        async Task<JsonElement> Send(HttpMethod method, string path, string? token, HttpContent? content, HttpStatusCode expected)
        {
            using var request = new HttpRequestMessage(method, "/api/v1" + path) { Content = content };
            if (token is not null) request.Headers.Authorization = new("Bearer", token);
            using var response = await api.Client.SendAsync(request);
            var text = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"{method} {path}: {(int)response.StatusCode} {text}");
            return response.Content.Headers.ContentType?.MediaType?.Contains("json") == true ? JsonSerializer.Deserialize<JsonElement>(text) : default;
        }

        async Task<string> Login(string email, string password) =>
            (await Send(HttpMethod.Post, "/auth/login", null, JsonContent.Create(new { email, password }), HttpStatusCode.OK)).GetProperty("accessToken").GetString()!;
        Task Register(string who, string role, string? company) => Send(HttpMethod.Post, "/auth/register", null,
            JsonContent.Create(new { fullName = "FEAT-02 " + who, email = scope.Email(who), password = Password, role, company, acceptTerms = true }), HttpStatusCode.Created);

        await Register("employer", "employer", "FEAT-02 Co");
        await Register("seeker", "user", null);
        var employer = await Login(scope.Email("employer"), Password);
        var seeker = await Login(scope.Email("seeker"), Password);
        var admin = await Login(scope.Email("admin"), adminPassword);

        var job = new { title = "Kỹ sư", description = "Phát triển API", location = "Hà Nội", workType = "Full-time", level = "Nhân viên", deadline = "2099-01-01", quantity = 1 };
        var jobId = (await Send(HttpMethod.Post, "/employer/jobs", employer, JsonContent.Create(job), HttpStatusCode.Created)).GetProperty("id").GetInt32();
        await Send(HttpMethod.Post, $"/admin/jobs/{jobId}/approve", admin, null, HttpStatusCode.NoContent);

        byte[] pdf = [.. "%PDF-1.4\n"u8, .. new byte[64]];
        using var cv = new MultipartFormDataContent { { new ByteArrayContent(pdf), "file", "cv.pdf" } };
        await Send(HttpMethod.Put, "/me/cv", seeker, cv, HttpStatusCode.OK);
        await Send(HttpMethod.Post, $"/jobs/{jobId}/applications", seeker, JsonContent.Create(new { }), HttpStatusCode.Created);

        async Task<JsonElement> Applicant() =>
            (await Send(HttpMethod.Get, $"/employer/applications?jobId={jobId}&search=FEAT-02&sort=name", employer, null, HttpStatusCode.OK)).GetProperty("items")[0];

        var id = (await Applicant()).GetProperty("applicationId").GetInt32();
        Assert.True((await Applicant()).GetProperty("hasCv").GetBoolean());

        await Send(HttpMethod.Put, $"/employer/applications/{id}/note", employer, JsonContent.Create(new { note = "lần một" }), HttpStatusCode.NoContent);
        await Send(HttpMethod.Put, $"/employer/applications/{id}/note", employer, JsonContent.Create(new { note = "lần hai" }), HttpStatusCode.NoContent);
        Assert.Equal("lần hai", (await Applicant()).GetProperty("note").GetString());

        await Send(HttpMethod.Post, $"/employer/applications/{id}/email", employer, JsonContent.Create(new { subject = "Chào", message = "Nội dung" }), HttpStatusCode.NoContent);
        await Send(HttpMethod.Post, "/employer/applications/status", employer, JsonContent.Create(new { ids = new[] { id }, status = "shortlisted" }), HttpStatusCode.OK);

        await Send(HttpMethod.Delete, $"/me/applications/{id}", seeker, null, HttpStatusCode.NoContent);

        var after = await Applicant();
        Assert.Equal("withdrawn", after.GetProperty("status").GetString());
        Assert.False(after.GetProperty("hasCv").GetBoolean());
        Assert.Equal(JsonValueKind.Null, after.GetProperty("cvName").ValueKind);
        await Send(HttpMethod.Get, $"/employer/applications/{id}/cv", employer, null, HttpStatusCode.NotFound);
        await Send(HttpMethod.Post, $"/employer/applications/{id}/email", employer, JsonContent.Create(new { subject = "Chào", message = "Nội dung" }), HttpStatusCode.Conflict);
    }
}
