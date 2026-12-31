using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// NEW-46 on the real stack (EF Core, MariaDB and file storage): what a client says about a CV is not trusted. A file that is not a document, is too
/// large or has too long a name is refused and leaves no row and no bytes; an accepted one is stored under a random name, with the path taken off the
/// client's name and the type read from the bytes. The single rules are in <c>FileStoreTests</c> and <c>tests/e2e/e2e.py</c>; this case is about what
/// reaches the database and the disk. Returns early when <c>JOBHOT_TEST_DB</c> is unset.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class CvMetadataValidationTests(DatabaseFixture database)
{
    private const int MaxCvBytes = 5 * 1024 * 1024; // Input.MaxCvBytes; this project only reaches the API over HTTP

    private static readonly string Password = "Aa1#" + Guid.NewGuid().ToString("N"); // pragma: allowlist secret (made per run)

    private static readonly byte[] Pdf = Encoding.ASCII.GetBytes("%PDF-1.4\n% NEW-46 acceptance CV, not a real document\n%%EOF\n");

    private sealed record Row(string Key, string Name, string Type, long Size, string Sha);

    [Fact]
    public async Task A_bad_cv_is_refused_and_an_accepted_one_is_sanitised_and_stored_under_a_random_name()
    {
        if (!database.Available) return;

        await using var scope = new TestScope(database, "new46");
        var storage = Path.Combine(scope.Scratch, "files");
        using var api = await RunningApi.StartAsync("Development", database.ApiSettings(storage));
        var http = api.Client;
        var email = scope.Email("seeker");

        using var registered = await http.PostAsJsonAsync("/api/v1/auth/register", new { fullName = "NEW-46 seeker", email, password = Password, role = "user", acceptTerms = true });
        Assert.True(registered.StatusCode == HttpStatusCode.Created, $"register: {(int)registered.StatusCode} {await registered.Content.ReadAsStringAsync()}\n{api.Output}");
        using var signedIn = await http.PostAsJsonAsync("/api/v1/auth/login", new { email, password = Password });
        Assert.True(signedIn.StatusCode == HttpStatusCode.OK, $"login: {(int)signedIn.StatusCode} {await signedIn.Content.ReadAsStringAsync()}");
        var token = (await signedIn.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("accessToken").GetString()!;
        http.DefaultRequestHeaders.Authorization = new("Bearer", token);

        async Task<(HttpStatusCode Status, string Body)> Upload(byte[] bytes, string name, string declaredType)
        {
            var part = new ByteArrayContent(bytes);
            part.Headers.ContentType = new MediaTypeHeaderValue(declaredType);
            using var form = new MultipartFormDataContent { { part, "file", name } };
            using var response = await http.PutAsync("/api/v1/me/cv", form);
            return (response.StatusCode, await response.Content.ReadAsStringAsync());
        }

        byte[] tooLarge = [.. Pdf, .. new byte[MaxCvBytes + 1 - Pdf.Length]];
        var refused = new (string What, byte[] Bytes, string Name, string Code)[]
        {
            ("a web page declared as a PDF", "<html><script>alert(1)</script></html>"u8.ToArray(), "cv.pdf", "profile.cv_invalid"),
            ("an image declared as a PDF", [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, .. new byte[64]], "cv.pdf", "profile.cv_invalid"),
            ("a zip that is not a DOCX", [0x50, 0x4B, 0x03, 0x04, .. new byte[64]], "cv.docx", "profile.cv_invalid"),
            ("one byte over the size cap", tooLarge, "cv.pdf", "profile.cv_too_large"),
            ("a name of 256 characters", Pdf, new string('a', 252) + ".pdf", "profile.cv_name_too_long"),
        };

        foreach (var (what, bytes, name, code) in refused)
        {
            var (status, body) = await Upload(bytes, name, "application/pdf");
            Assert.True(status == HttpStatusCode.BadRequest, $"{what}: {(int)status} {body}\n{api.Output}");
            Assert.Equal(code, JsonSerializer.Deserialize<JsonElement>(body).GetProperty("code").GetString());
            Assert.Empty(await RowsAsync(email));
            Assert.Empty(StoredNames(storage));
        }

        // Accepted: a path in the name and a declared type that is wrong. The same file twice gets two unrelated names.
        for (var upload = 0; upload < 2; upload++)
        {
            var (status, body) = await Upload(Pdf, "../../../etc/passwd.pdf", "text/html");
            Assert.True(status == HttpStatusCode.OK, $"accepted upload: {(int)status} {body}\n{api.Output}");
            Assert.Equal("passwd.pdf", JsonSerializer.Deserialize<JsonElement>(body).GetProperty("cvName").GetString());
        }

        var rows = await RowsAsync(email);
        var sha = Convert.ToHexStringLower(SHA256.HashData(Pdf));
        Assert.Equal(2, rows.Count);
        Assert.All(rows, row =>
        {
            Assert.Matches("^[0-9a-f]{32}$", row.Key);
            Assert.DoesNotContain(row.Key, sha, StringComparison.Ordinal); // not derived from the content
            Assert.Equal("passwd.pdf", row.Name);
            Assert.Equal("application/pdf", row.Type);
            Assert.Equal((long)Pdf.Length, row.Size);
            Assert.Equal(sha, row.Sha);
        });
        Assert.NotEqual(rows[0].Key, rows[1].Key);
        // On disk there are those two names and nothing called after the client's, inside the storage folder or beside it.
        Assert.Equal(rows.Select(r => r.Key).Order(StringComparer.Ordinal), StoredNames(storage).Order(StringComparer.Ordinal));
        Assert.Empty(Directory.EnumerateFiles(scope.Scratch, "*passwd*", SearchOption.AllDirectories));
    }

    private static List<string> StoredNames(string storage) =>
        Directory.Exists(storage) ? Directory.EnumerateFiles(storage, "*", SearchOption.AllDirectories).Select(path => Path.GetFileName(path)!).ToList() : [];

    private async Task<List<Row>> RowsAsync(string email)
    {
        await using var db = await database.OpenAsync();
        await using var cmd = new MySqlCommand(
            "SELECT f.storage_key, f.original_name, f.content_type, f.size_bytes, f.sha256 FROM stored_files f JOIN users u ON u.id = f.owner_user_id WHERE u.email = @e ORDER BY f.id", db);
        cmd.Parameters.AddWithValue("@e", email);
        await using var reader = await cmd.ExecuteReaderAsync();
        var rows = new List<Row>();
        while (await reader.ReadAsync())
            rows.Add(new Row(reader.GetString(0), reader.GetString(1), reader.GetString(2), Convert.ToInt64(reader.GetValue(3)), reader.GetString(4)));
        return rows;
    }
}
