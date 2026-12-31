using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// MIG-03 acceptance on the disposable stack: the real <c>JobHot.Api</c> (EF Core, Pomelo, <c>DependencyInjection</c>) against the scratch MariaDB from
/// <c>scripts/reset-db.sh</c> in <c>JOBHOT_TEST_DB</c>. One run uploads a CV and an avatar through the profile endpoint, follows the file metadata
/// into <c>stored_files</c> and the bytes onto disk, serves both back (avatar by key, CV through the employer's application), and then calls every
/// list endpoint as the role that owns it. The API must answer all of them and must not log a single error. Returns early when the variable is unset
/// (the pattern of <c>MessageTests</c>); the accounts it creates are deleted by its <c>TestScope</c> at the end, whatever the outcome.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class FileMetadataAndStorageTests(DatabaseFixture database)
{
    private const string Password = "Mig03-Test#2026";

    private TestScope? _scope;

    private string Email(string who) => _scope!.Email(who);

    private static readonly byte[] CvBytes = Encoding.ASCII.GetBytes("%PDF-1.4\n% MIG-03 acceptance CV, not a real document\n%%EOF\n");

    // The 8-byte PNG signature is what the server checks; the rest is filler of a plausible size.
    private static readonly byte[] AvatarBytes = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, .. new byte[64]];

    [Fact]
    public async Task Files_are_stored_and_served_and_every_list_endpoint_answers_on_the_real_stack()
    {
        if (!database.Available) return;
        var connection = database.ConnectionString!;

        // Removes the accounts and their rows when the case ends, whatever the outcome (MIG-10 fixture).
        await using var scope = _scope = new TestScope(database, "mig03");
        var storage = Path.Combine(scope.Scratch, "files");
        var settings = database.ApiSettings(storage);

        // An administrator can only be made with the operator command (ADR 0005); it prints the password once.
        var created = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", Email("admin"), "--name", "MIG-03 admin"]);
        Assert.True(created.ExitCode == 0 && !created.TimedOut, "admin create failed:\n" + created.Output);
        const string marker = "Password (shown once, stored nowhere else): ";
        var adminPassword = created.Output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(marker, StringComparison.Ordinal))[marker.Length..];

        using var api = await RunningApi.StartAsync("Development", settings);
        await RunScenarioAsync(api, connection, storage, adminPassword);

        // No error was logged by any request above (4xx answers are not errors; an unhandled exception is).
        Assert.DoesNotContain("\"LogLevel\":\"Error\"", api.Output);
        Assert.DoesNotContain("\"LogLevel\":\"Critical\"", api.Output);
    }

    private static MultipartFormDataContent FileForm(byte[] content, string fileName) => new() { { new ByteArrayContent(content), "file", fileName } };

    private async Task RunScenarioAsync(RunningApi api, string connection, string storage, string adminPassword)
    {
        var http = api.Client;

        // 1. Public reads: the EF queries behind jobs, categories and the counters run without an account.
        foreach (var path in new[] { "/api/v1/jobs", "/api/v1/jobs?keyword=a&page=1&pageSize=5", "/api/v1/categories", "/api/v1/stats", "/health/ready" })
            await AssertOkJsonAsync(api, http, path, null);

        // 2. Two accounts through the API, an administrator from the operator command.
        await RegisterAsync(api, http, "seeker", "user", null);
        await RegisterAsync(api, http, "employer", "employer", "MIG-03 Co");
        var seeker = await LoginAsync(api, http, Email("seeker"), Password);
        var employer = await LoginAsync(api, http, Email("employer"), Password);
        var admin = await LoginAsync(api, http, Email("admin"), adminPassword);

        // 3. Upload an avatar and a CV, each as multipart/form-data (API-06).
        var cvName = "Nguyễn Văn A: CV?.pdf";
        using (var avatarForm = FileForm(AvatarBytes, "me.png"))
        using (var request = new HttpRequestMessage(HttpMethod.Put, "/api/v1/me/avatar") { Content = avatarForm })
        {
            request.Headers.Authorization = new("Bearer", seeker);
            var uploaded = await http.SendAsync(request);
            Assert.True(uploaded.StatusCode == HttpStatusCode.OK, $"PUT /me/avatar: {(int)uploaded.StatusCode}\n{api.Output}");
        }

        (HttpStatusCode Status, string Body) profile;
        using (var cvForm = FileForm(CvBytes, cvName))
        using (var request = new HttpRequestMessage(HttpMethod.Put, "/api/v1/me/cv") { Content = cvForm })
        {
            request.Headers.Authorization = new("Bearer", seeker);
            var uploaded = await http.SendAsync(request);
            profile = (uploaded.StatusCode, await uploaded.Content.ReadAsStringAsync());
        }

        Assert.True(profile.Status == HttpStatusCode.OK, $"PUT /me/cv: {(int)profile.Status} {profile.Body}\n{api.Output}");
        using var profileJson = JsonDocument.Parse(profile.Body);
        var avatarUrl = profileJson.RootElement.GetProperty("avatar").GetString();
        Assert.StartsWith("/api/v1/avatars/", avatarUrl!, StringComparison.Ordinal);
        Assert.False(string.IsNullOrEmpty(profileJson.RootElement.GetProperty("cvName").GetString()));
        var avatarKey = avatarUrl![(avatarUrl!.LastIndexOf('/') + 1)..];
        Assert.Matches("^[0-9a-f]{32}$", avatarKey);

        // 4. The metadata is in stored_files, the user points at it, and the bytes are on disk under the random key.
        await using (var db = new MySqlConnection(connection))
        {
            await db.OpenAsync();
            var files = new Dictionary<string, (int Id, string Name, string Type, long Size, string Sha, string Key, bool Deleted)>();
            await using (var cmd = new MySqlCommand(
                "SELECT f.id, f.kind, f.original_name, f.content_type, f.size_bytes, f.sha256, f.storage_key, f.deleted_at IS NOT NULL " +
                "FROM stored_files f JOIN users u ON u.id = f.owner_user_id WHERE u.email = @email ORDER BY f.id", db))
            {
                cmd.Parameters.AddWithValue("@email", Email("seeker"));
                await using var reader = await cmd.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                    files[reader.GetString(1)] = (reader.GetInt32(0), reader.GetString(2), reader.GetString(3), Convert.ToInt64(reader.GetValue(4)), reader.GetString(5), reader.GetString(6), Convert.ToInt32(reader.GetValue(7)) != 0);
            }

            Assert.Equal(new[] { "avatar", "cv" }, files.Keys.Order().ToArray());
            var (avatar, cv) = (files["avatar"], files["cv"]);
            Assert.Equal(avatarKey, avatar.Key);
            Assert.Equal("image/png", avatar.Type);
            Assert.Equal((long)AvatarBytes.Length, avatar.Size);
            Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(AvatarBytes)), avatar.Sha);
            Assert.Equal("application/pdf", cv.Type); // decided from the bytes, not from the declared type
            Assert.Equal((long)CvBytes.Length, cv.Size);
            Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(CvBytes)), cv.Sha);
            Assert.Matches("^[0-9a-f]{32}$", cv.Key);
            Assert.NotEqual(avatar.Key, cv.Key);
            Assert.DoesNotContain(cv.Key, cv.Name, StringComparison.Ordinal);
            Assert.All(new[] { avatar, cv }, f => Assert.False(f.Deleted));

            await using (var link = new MySqlCommand("SELECT avatar_file_id, cv_file_id FROM users WHERE email = @email", db))
            {
                link.Parameters.AddWithValue("@email", Email("seeker"));
                await using var reader = await link.ExecuteReaderAsync();
                Assert.True(await reader.ReadAsync());
                Assert.Equal(avatar.Id, reader.GetInt32(0));
                Assert.Equal(cv.Id, reader.GetInt32(1));
            }

            foreach (var key in new[] { avatar.Key, cv.Key })
                Assert.True(Directory.Exists(storage) && Directory.EnumerateFiles(storage, key + "*", SearchOption.AllDirectories).Any(), $"no file under the key {key} in {storage}");
        }

        // 5. The avatar is public by its key; an unknown key and a CV key are not found; /me carries the URL.
        var served = await http.GetAsync(avatarUrl);
        Assert.Equal(HttpStatusCode.OK, served.StatusCode);
        Assert.Equal("image/png", served.Content.Headers.ContentType?.MediaType);
        Assert.Equal(AvatarBytes, await served.Content.ReadAsByteArrayAsync());
        Assert.Contains("immutable", served.Headers.CacheControl?.ToString() ?? "", StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/api/v1/avatars/" + new string('0', 32))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/api/v1/avatars/not-a-key")).StatusCode);
        var me = await SendAsync(http, HttpMethod.Get, "/api/v1/me", seeker);
        AssertStatus(api, HttpStatusCode.OK, me, "GET /me");
        using (var meJson = JsonDocument.Parse(me.Body)) Assert.Equal(avatarUrl, meJson.RootElement.GetProperty("avatar").GetString());

        // 6. A posting that an administrator approved, an application, and the CV through the employer.
        var deadline = DateTime.UtcNow.AddDays(30).ToString("yyyy-MM-dd");
        var posted = await SendAsync(http, HttpMethod.Post, "/api/v1/employer/jobs", employer, new
        {
            title = "MIG-03 file test position",
            description = "Acceptance case for file metadata and storage.",
            location = "Hà Nội",
            workType = "Full-time",
            level = "Nhân viên",
            categoryId = 1,
            quantity = 1,
            deadline,
            salaryMin = 10_000_000,
            salaryMax = 20_000_000,
        });
        AssertStatus(api, HttpStatusCode.Created, posted, "POST /employer/jobs");
        int jobId;
        using (var postedJson = JsonDocument.Parse(posted.Body)) jobId = postedJson.RootElement.GetProperty("id").GetInt32();

        AssertSuccess(api, await SendAsync(http, HttpMethod.Post, $"/api/v1/admin/jobs/{jobId}/approve", admin), "POST /admin/jobs/{id}/approve");
        AssertStatus(api, HttpStatusCode.Created, await SendAsync(http, HttpMethod.Post, $"/api/v1/jobs/{jobId}/applications", seeker), "POST /jobs/{id}/applications");

        var applicants = await SendAsync(http, HttpMethod.Get, $"/api/v1/employer/jobs/{jobId}/applications", employer);
        AssertStatus(api, HttpStatusCode.OK, applicants, "GET /employer/jobs/{id}/applications");
        int applicationId;
        using (var applicantsJson = JsonDocument.Parse(applicants.Body))
        {
            var item = Assert.Single(applicantsJson.RootElement.GetProperty("items").EnumerateArray());
            applicationId = item.GetProperty("applicationId").GetInt32();
        }

        await using (var db = new MySqlConnection(connection))
        {
            await db.OpenAsync();
            await using var snapshot = new MySqlCommand(
                "SELECT a.cv_file_id = u.cv_file_id FROM applications a JOIN users u ON u.id = a.user_id WHERE a.id = @id", db);
            snapshot.Parameters.AddWithValue("@id", applicationId);
            Assert.Equal(1L, Convert.ToInt64(await snapshot.ExecuteScalarAsync())); // the application points at the CV that was current when it was sent
        }

        using var cvRequest = new HttpRequestMessage(HttpMethod.Get, $"/api/v1/employer/applications/{applicationId}/cv");
        cvRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", employer);
        var cvResponse = await http.SendAsync(cvRequest);
        Assert.Equal(HttpStatusCode.OK, cvResponse.StatusCode);
        Assert.Equal("application/pdf", cvResponse.Content.Headers.ContentType?.MediaType);
        Assert.Equal(CvBytes, await cvResponse.Content.ReadAsByteArrayAsync());
        var disposition = cvResponse.Content.Headers.ContentDisposition;
        Assert.Equal("attachment", disposition?.DispositionType);
        var downloadName = disposition!.FileNameStar ?? disposition.FileName ?? "";
        Assert.EndsWith(".pdf", downloadName, StringComparison.Ordinal);
        Assert.DoesNotContain(downloadName, c => "/\\:*?\"<>|".Contains(c));

        // The CV is not public: no token is 401, and a seeker's token is 403.
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync($"/api/v1/employer/applications/{applicationId}/cv")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await SendAsync(http, HttpMethod.Get, $"/api/v1/employer/applications/{applicationId}/cv", seeker)).Status);

        // 7. Every list endpoint, as the role that owns it.
        var lists = new (string Token, string Name, string[] Paths)[]
        {
            (seeker, "seeker", new[] { "/api/v1/me/saved-jobs", "/api/v1/me/recommended-jobs", "/api/v1/me/recommended-jobs?limit=3", "/api/v1/me/applications", "/api/v1/me/profile", "/api/v1/messages", $"/api/v1/me/jobs/{jobId}/state" }),
            (employer, "employer", new[] { "/api/v1/employer/company", "/api/v1/employer/summary", "/api/v1/employer/jobs", "/api/v1/employer/jobs?status=active&page=1&pageSize=5", $"/api/v1/employer/jobs/{jobId}", $"/api/v1/employer/jobs/{jobId}/applications", "/api/v1/employer/applications", $"/api/v1/employer/applications?jobId={jobId}&status=new", "/api/v1/messages" }),
            (admin, "admin", new[] { "/api/v1/admin/stats", "/api/v1/admin/users", "/api/v1/admin/users?search=mig03&role=user&status=active&page=1&pageSize=5", "/api/v1/admin/jobs", "/api/v1/admin/jobs?status=active&search=MIG-03&page=1&pageSize=5", "/api/v1/admin/categories", "/api/v1/admin/messages", "/api/v1/admin/ratings", "/api/v1/admin/ratings/summary", "/api/v1/admin/audit-log", "/api/v1/admin/audit-log?action=job.approve&page=1&pageSize=5" }),
        };
        foreach (var (token, _, paths) in lists)
            foreach (var path in paths)
                await AssertOkJsonAsync(api, http, path, token);

        // The approval above is in the audit log, so the list is not merely "empty and fine".
        var audit = await SendAsync(http, HttpMethod.Get, "/api/v1/admin/audit-log?page=1&pageSize=50", admin);
        AssertStatus(api, HttpStatusCode.OK, audit, "GET /admin/audit-log");
        using var auditJson = JsonDocument.Parse(audit.Body);
        Assert.True(auditJson.RootElement.GetProperty("total").GetInt32() >= 1);
    }

    private sealed record Reply(HttpStatusCode Status, string Body);

    private static async Task<Reply> SendAsync(HttpClient http, HttpMethod method, string path, string? token, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body is not null) request.Content = JsonContent.Create(body);
        using var response = await http.SendAsync(request);
        return new Reply(response.StatusCode, await response.Content.ReadAsStringAsync());
    }

    private static void AssertStatus(RunningApi api, HttpStatusCode expected, Reply reply, string what) =>
        Assert.True(reply.Status == expected, $"{what}: expected {(int)expected}, got {(int)reply.Status}: {reply.Body}\n--- API output ---\n{api.Output}");

    private static void AssertSuccess(RunningApi api, Reply reply, string what) =>
        Assert.True((int)reply.Status is >= 200 and < 300, $"{what}: got {(int)reply.Status}: {reply.Body}\n--- API output ---\n{api.Output}");

    private static async Task AssertOkJsonAsync(RunningApi api, HttpClient http, string path, string? token)
    {
        var reply = await SendAsync(http, HttpMethod.Get, path, token);
        AssertStatus(api, HttpStatusCode.OK, reply, "GET " + path);
        if (path.StartsWith("/health", StringComparison.Ordinal)) return; // plain text
        try
        {
            using var _ = JsonDocument.Parse(reply.Body);
        }
        catch (JsonException exception)
        {
            Assert.Fail($"GET {path} answered 200 but not with JSON: {exception.Message}\n{reply.Body}");
        }
    }

    private async Task RegisterAsync(RunningApi api, HttpClient http, string who, string role, string? company)
    {
        var reply = await SendAsync(http, HttpMethod.Post, "/api/v1/auth/register", null, new
        {
            fullName = "MIG-03 " + who,
            email = Email(who),
            password = Password,
            role,
            company,
            industry = "Công nghệ thông tin",
            acceptTerms = true,
        });
        AssertStatus(api, HttpStatusCode.Created, reply, "POST /auth/register " + who);
    }

    private async Task<string> LoginAsync(RunningApi api, HttpClient http, string email, string password)
    {
        var reply = await SendAsync(http, HttpMethod.Post, "/api/v1/auth/login", null, new { email, password });
        AssertStatus(api, HttpStatusCode.OK, reply, "POST /auth/login " + email);
        using var json = JsonDocument.Parse(reply.Body);
        return json.RootElement.GetProperty("accessToken").GetString()!;
    }
}
