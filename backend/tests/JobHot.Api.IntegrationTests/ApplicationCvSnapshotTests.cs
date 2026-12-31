using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// NEW-20 on the real stack (EF Core, MariaDB and file storage): an application keeps the CV it was sent with. A candidate applies, uploads another CV,
/// and the employer still gets the first one, by name in the applicant list and byte for byte as a download. An application sent after the change gets
/// the new one. <c>FileMetadataAndStorageTests</c> covers upload, storage and access to the CV. Returns early when <c>JOBHOT_TEST_DB</c> is unset.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class ApplicationCvSnapshotTests(DatabaseFixture database)
{
    private static readonly string Password = "Aa1#" + Guid.NewGuid().ToString("N"); // pragma: allowlist secret (made per run)

    private static readonly byte[] FirstCv = Encoding.ASCII.GetBytes("%PDF-1.4\n% NEW-20 first CV, not a real document\n%%EOF\n");
    private static readonly byte[] SecondCv = Encoding.ASCII.GetBytes("%PDF-1.4\n% NEW-20 second CV, sent nowhere yet, longer than the first\n%%EOF\n");

    [Fact]
    public async Task The_employer_gets_the_cv_as_it_was_when_the_application_was_sent()
    {
        if (!database.Available) return;

        await using var scope = new TestScope(database, "new20");
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));

        var made = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", scope.Email("admin"), "--name", "NEW-20 admin"]);
        Assert.True(made.ExitCode == 0 && !made.TimedOut, made.Output);
        const string marker = "Password (shown once, stored nowhere else): ";
        var adminPassword = made.Output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(marker, StringComparison.Ordinal))[marker.Length..];

        using var api = await RunningApi.StartAsync("Development", settings);
        var http = api.Client;

        async Task<HttpResponseMessage> Request(HttpMethod method, string path, string? token, HttpContent? content, HttpStatusCode expected)
        {
            using var request = new HttpRequestMessage(method, "/api/v1" + path) { Content = content };
            if (token is not null) request.Headers.Authorization = new("Bearer", token);
            var response = await http.SendAsync(request);
            if (response.StatusCode != expected) Assert.Fail($"{method} {path}: {(int)response.StatusCode} {await response.Content.ReadAsStringAsync()}\n{api.Output}");
            return response;
        }

        async Task<JsonElement> Send(HttpMethod method, string path, string? token, object? body, HttpStatusCode expected)
        {
            using var response = await Request(method, path, token, body is null ? null : JsonContent.Create(body), expected);
            var text = await response.Content.ReadAsStringAsync();
            return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
        }

        async Task<string> Login(string email, string password) =>
            (await Send(HttpMethod.Post, "/auth/login", null, new { email, password }, HttpStatusCode.OK)).GetProperty("accessToken").GetString()!;

        await Send(HttpMethod.Post, "/auth/register", null, new { fullName = "NEW-20 HR", email = scope.Email("employer"), password = Password, role = "employer", company = "NEW-20 Co", acceptTerms = true }, HttpStatusCode.Created);
        await Send(HttpMethod.Post, "/auth/register", null, new { fullName = "NEW-20 seeker", email = scope.Email("seeker"), password = Password, role = "user", acceptTerms = true }, HttpStatusCode.Created);
        var employer = await Login(scope.Email("employer"), Password);
        var seeker = await Login(scope.Email("seeker"), Password);
        var admin = await Login(scope.Email("admin"), adminPassword);

        async Task<int> ApprovedJob(string title)
        {
            var job = new { title = $"NEW-20 {title}", description = "Phát triển API", location = "Hà Nội", workType = "Full-time", level = "Nhân viên", deadline = "2099-01-01", quantity = 1 };
            var id = (await Send(HttpMethod.Post, "/employer/jobs", employer, job, HttpStatusCode.Created)).GetProperty("id").GetInt32();
            await Send(HttpMethod.Post, $"/admin/jobs/{id}/approve", admin, null, HttpStatusCode.NoContent);
            return id;
        }

        async Task Upload(byte[] bytes, string name)
        {
            var part = new ByteArrayContent(bytes);
            part.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
            using var form = new MultipartFormDataContent { { part, "file", name } };
            using var response = await Request(HttpMethod.Put, "/me/cv", seeker, form, HttpStatusCode.OK);
        }

        async Task<int> AssertEmployerSees(int jobId, byte[] bytes, string name)
        {
            var list = await Send(HttpMethod.Get, $"/employer/jobs/{jobId}/applications", employer, null, HttpStatusCode.OK);
            var item = Assert.Single(list.GetProperty("items").EnumerateArray().ToList());
            Assert.True(item.GetProperty("hasCv").GetBoolean());
            Assert.Equal(name, item.GetProperty("cvName").GetString());
            var applicationId = item.GetProperty("applicationId").GetInt32();

            using var download = await Request(HttpMethod.Get, $"/employer/applications/{applicationId}/cv", employer, null, HttpStatusCode.OK);
            Assert.Equal("application/pdf", download.Content.Headers.ContentType?.MediaType);
            Assert.Equal(bytes, await download.Content.ReadAsByteArrayAsync());
            var disposition = download.Content.Headers.ContentDisposition;
            Assert.Equal(name, (disposition?.FileNameStar ?? disposition?.FileName)?.Trim('"'));
            return applicationId;
        }

        var before = await ApprovedJob("applied before the change");
        var after = await ApprovedJob("applied after the change");

        await Upload(FirstCv, "cv-first.pdf");
        await Send(HttpMethod.Post, $"/jobs/{before}/applications", seeker, null, HttpStatusCode.Created);
        var sent = await AssertEmployerSees(before, FirstCv, "cv-first.pdf");

        await Upload(SecondCv, "cv-second.pdf");
        var profile = await Send(HttpMethod.Get, "/me/profile", seeker, null, HttpStatusCode.OK);
        Assert.Equal("cv-second.pdf", profile.GetProperty("cvName").GetString()); // the profile really changed

        Assert.Equal(sent, await AssertEmployerSees(before, FirstCv, "cv-first.pdf"));

        await Send(HttpMethod.Post, $"/jobs/{after}/applications", seeker, null, HttpStatusCode.Created);
        await AssertEmployerSees(after, SecondCv, "cv-second.pdf");
        await AssertEmployerSees(before, FirstCv, "cv-first.pdf");
    }
}
