using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// API-01 on the real API: every error under <c>/api</c> is an RFC 7807 <c>application/problem+json</c> with a stable <c>code</c> the client can translate, including the
/// ones nothing in an endpoint writes (no token, unknown route, wrong method, wrong media type, malformed body). No database is needed: nothing here reaches it.
/// </summary>
public sealed class ErrorContractTests : IDisposable
{
    private readonly string _scratch = Directory.CreateTempSubdirectory("jobhot-api01-").FullName;

    public void Dispose()
    {
        try { Directory.Delete(_scratch, recursive: true); }
        catch (IOException) { /* a scratch folder that stays behind harms nothing */ }
        catch (UnauthorizedAccessException) { }
    }

    private Dictionary<string, string> Settings() => new()
    {
        ["ConnectionStrings__JobHot"] = "Server=127.0.0.1;Port=1;Database=jobhot;User ID=jobhot_app;Password=Zq8-not-reachable",
        ["Security__HashKey"] = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)),
        ["Storage__Path"] = Path.Combine(_scratch, "files"),
        ["RateLimiting__GeneralPermitsPerMinute"] = "10000",
        ["RateLimiting__AuthPermitsPerMinute"] = "1000",
    };

    [Fact]
    public async Task Every_error_is_a_problem_with_a_stable_code()
    {
        using var api = await RunningApi.StartAsync("Development", Settings());

        var cases = new (string Name, Func<Task<HttpResponseMessage>> Send, HttpStatusCode Status, string Code)[]
        {
            ("employer area without a token", () => api.Client.GetAsync("/api/v1/employer/jobs"), HttpStatusCode.Unauthorized, "auth.unauthenticated"),
            ("admin area without a token", () => api.Client.GetAsync("/api/v1/admin/users"), HttpStatusCode.Unauthorized, "auth.unauthenticated"),
            ("seeker area without a token", () => api.Client.GetAsync("/api/v1/me/saved-jobs"), HttpStatusCode.Unauthorized, "auth.unauthenticated"),
            ("inbox without a token", () => api.Client.GetAsync("/api/v1/messages"), HttpStatusCode.Unauthorized, "auth.unauthenticated"),
            ("a token that is not one", () => With(api, HttpMethod.Get, "/api/v1/me", "Bearer not-a-token"), HttpStatusCode.Unauthorized, "auth.unauthenticated"),
            ("an unknown route", () => api.Client.GetAsync("/api/v1/no-such-route"), HttpStatusCode.NotFound, "not_found"),
            ("the wrong method", () => api.Client.DeleteAsync("/api/v1/jobs"), HttpStatusCode.MethodNotAllowed, "method_not_allowed"),
            ("a malformed JSON body", () => api.Client.PostAsync("/api/v1/contact", new StringContent("{bad", Encoding.UTF8, "application/json")), HttpStatusCode.BadRequest, "bad_request"),
            ("a body that is not JSON", () => api.Client.PostAsync("/api/v1/contact", new StringContent("x", Encoding.UTF8, "text/plain")), HttpStatusCode.UnsupportedMediaType, "unsupported_media_type"),
        };

        foreach (var (name, send, status, code) in cases)
        {
            using var response = await send();
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == status, $"{name}: expected {(int)status}, got {(int)response.StatusCode}\n{body}\n{api.Output}");
            Assert.True(response.Content.Headers.ContentType?.MediaType == "application/problem+json", $"{name}: content type was {response.Content.Headers.ContentType}\n{body}");

            using var json = JsonDocument.Parse(body);
            Assert.True(json.RootElement.TryGetProperty("code", out var actual) && actual.GetString() == code, $"{name}: expected code '{code}'\n{body}");
            Assert.True(json.RootElement.TryGetProperty("status", out var echoed) && echoed.GetInt32() == (int)status, $"{name}: the body's status must match the response\n{body}");
        }
    }

    private static Task<HttpResponseMessage> With(RunningApi api, HttpMethod method, string path, string authorization)
    {
        var request = new HttpRequestMessage(method, path);
        request.Headers.TryAddWithoutValidation("Authorization", authorization);
        return api.Client.SendAsync(request);
    }
}
