using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// MIG-06: one test matrix over EVERY operation of the v1 API, on the real <c>JobHot.Api</c> process against the scratch MariaDB (MIG-10). The list of operations is
/// not written here: it is <c>docs/api/v1.openapi.json</c>, which is built from the route table (MIG-02), so a new route is covered the day it is added and a route that
/// loses its role check fails here. For each operation, as far as it applies: (1) a missing token answers 401, (2) a token of a role the route does not allow answers 403,
/// (3) the right role with an empty body to a route that has required fields answers a 4xx validation problem, never 2xx or 5xx, (4) the right role with an id that does
/// not exist never answers 5xx, 401 or 403, (5) every read route without parameters answers 200 with JSON for each role allowed to call it. Everywhere: no 5xx, and
/// every non-2xx is <c>application/problem+json</c> with a stable <c>code</c>. Happy paths of WRITES need data and are the per-flow rows in TODO (NEW-05 and its siblings).
/// Each case returns early when <c>JOBHOT_TEST_DB</c> is unset; the accounts it makes are removed by <see cref="TestScope"/>.
/// </summary>
[Collection(DatabaseCollection.Name)]
public sealed class EndpointMatrixTests(DatabaseFixture database)
{
    private const string Password = "Matrix#2026-pw"; // pragma: allowlist secret
    private static readonly string[] Roles = ["admin", "user", "employer"];

    private sealed record Operation(string Method, string Template, string Path, bool Secured, string[] AllowedRoles, bool NeedsBody, bool HasPathParameters, bool HasRequiredQuery)
    {
        public string Name => $"{Method} {Template}";
    }

    private sealed record Reply(HttpStatusCode Status, string Body, string? ContentType);

    private sealed class Stack(RunningApi api, Dictionary<string, string> tokens) : IDisposable
    {
        public RunningApi Api { get; } = api;
        public Dictionary<string, string> Tokens { get; } = tokens;

        public void Dispose() => Api.Dispose();
    }

    // ---- the cases -----------------------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task Every_secured_route_refuses_a_missing_token_and_a_role_it_does_not_allow()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "mx1");
        using var stack = await StartAsync(scope);
        var failures = new List<string>();

        foreach (var op in LoadOperations().Where(o => o.Secured))
        {
            var none = await SendAsync(stack, op, null, withBody: op.NeedsBody);
            if (none.Status != HttpStatusCode.Unauthorized) failures.Add($"{op.Name}: no token answered {(int)none.Status}, expected 401");
            else Problem(failures, op, "no token", none, "auth.unauthenticated");

            if (op.AllowedRoles.Length == 0) continue; // any signed-in role may call it
            foreach (var role in Roles.Except(op.AllowedRoles))
            {
                var reply = await SendAsync(stack, op, stack.Tokens[role], withBody: op.NeedsBody);
                if (reply.Status != HttpStatusCode.Forbidden) failures.Add($"{op.Name}: role '{role}' answered {(int)reply.Status}, expected 403");
                else Problem(failures, op, $"role {role}", reply);
            }
        }

        Assert.True(failures.Count == 0, string.Join('\n', failures) + "\n" + stack.Api.Output);
    }

    [Fact]
    public async Task Public_routes_need_no_token_and_never_fail_on_the_server()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "mx2");
        using var stack = await StartAsync(scope);
        var failures = new List<string>();

        foreach (var op in LoadOperations().Where(o => !o.Secured))
        {
            var reply = await SendAsync(stack, op, null, withBody: op.NeedsBody);
            if (reply.Status is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden || (int)reply.Status >= 500) failures.Add($"{op.Name}: answered {(int)reply.Status} to an anonymous caller");
            else if ((int)reply.Status >= 400) Problem(failures, op, "anonymous", reply);
        }

        Assert.True(failures.Count == 0, string.Join('\n', failures) + "\n" + stack.Api.Output);
    }

    [Fact]
    public async Task A_route_with_required_fields_rejects_an_empty_body_with_a_validation_problem()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "mx3");
        using var stack = await StartAsync(scope);
        var failures = new List<string>();

        foreach (var op in LoadOperations().Where(o => o.NeedsBody && !o.HasPathParameters))
        {
            var role = op.Secured ? (op.AllowedRoles.Length > 0 ? op.AllowedRoles[0] : "user") : null;
            var reply = await SendAsync(stack, op, role is null ? null : stack.Tokens[role], withBody: true);
            if ((int)reply.Status is < 400 or >= 500) failures.Add($"{op.Name}: an empty body answered {(int)reply.Status}, expected a 4xx validation problem");
            else Problem(failures, op, "empty body", reply);
        }

        Assert.True(failures.Count == 0, string.Join('\n', failures) + "\n" + stack.Api.Output);
    }

    [Fact]
    public async Task A_record_that_does_not_exist_is_never_a_server_error_or_a_leak()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "mx4");
        using var stack = await StartAsync(scope);
        var failures = new List<string>();

        foreach (var op in LoadOperations().Where(o => o.HasPathParameters && o.Secured))
        {
            var role = op.AllowedRoles.Length > 0 ? op.AllowedRoles[0] : "user";
            var reply = await SendAsync(stack, op, stack.Tokens[role], withBody: op.NeedsBody);
            if ((int)reply.Status >= 500 || reply.Status is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) failures.Add($"{op.Name}: an unknown id answered {(int)reply.Status} for role '{role}'");
            else if ((int)reply.Status >= 400) Problem(failures, op, "unknown id", reply);
        }

        Assert.True(failures.Count == 0, string.Join('\n', failures) + "\n" + stack.Api.Output);
    }

    [Fact]
    public async Task Every_read_route_without_parameters_answers_200_with_json_for_each_allowed_role()
    {
        if (!database.Available) return;
        await using var scope = new TestScope(database, "mx5");
        using var stack = await StartAsync(scope);
        var failures = new List<string>();
        var checkedRoutes = 0;

        foreach (var op in LoadOperations().Where(o => o.Method == "GET" && !o.HasPathParameters && !o.HasRequiredQuery))
        {
            string?[] roles = !op.Secured ? new string?[] { null } : op.AllowedRoles.Length > 0 ? op.AllowedRoles : new[] { "user" };
            foreach (var role in roles)
            {
                var reply = await SendAsync(stack, op, role is null ? null : stack.Tokens[role], withBody: false);
                checkedRoutes += 1;
                if (reply.Status != HttpStatusCode.OK) { failures.Add($"{op.Name} as {role ?? "anonymous"}: answered {(int)reply.Status}: {Trim(reply.Body)}"); continue; }
                if (reply.ContentType is not ("application/json" or "application/json; charset=utf-8")) { failures.Add($"{op.Name}: content type {reply.ContentType}"); continue; }
                try { using var _ = JsonDocument.Parse(reply.Body); }
                catch (JsonException) { failures.Add($"{op.Name}: the body is not JSON"); }
            }
        }

        Assert.True(checkedRoutes >= 15, $"only {checkedRoutes} read routes were checked; is the OpenAPI document found?");
        Assert.True(failures.Count == 0, string.Join('\n', failures) + "\n" + stack.Api.Output);
    }

    [Fact]
    public void The_matrix_covers_the_whole_route_table()
    {
        var operations = LoadOperations();
        Assert.True(operations.Count >= 58, $"only {operations.Count} operations in docs/api/v1.openapi.json");
        Assert.Contains(operations, o => o.Secured && o.AllowedRoles.Contains("admin"));
        Assert.Contains(operations, o => o.Secured && o.AllowedRoles.Contains("employer"));
        Assert.Contains(operations, o => o.Secured && o.AllowedRoles.Contains("user"));
        Assert.Contains(operations, o => !o.Secured);
    }

    // ---- the operations, read from the OpenAPI document ---------------------------------------------------------------------------------------

    private static List<Operation> LoadOperations()
    {
        string? file = null;
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var candidate = Path.Combine(dir.FullName, "docs", "api", "v1.openapi.json");
            if (File.Exists(candidate)) { file = candidate; break; }
        }

        Assert.True(file is not null, "docs/api/v1.openapi.json was not found above the test output folder.");
        using var document = JsonDocument.Parse(File.ReadAllText(file!));
        var root = document.RootElement;
        var schemas = root.GetProperty("components").GetProperty("schemas");
        var result = new List<Operation>();

        foreach (var path in root.GetProperty("paths").EnumerateObject())
        {
            foreach (var method in path.Value.EnumerateObject())
            {
                var op = method.Value;
                var parameters = op.TryGetProperty("parameters", out var p) ? p.EnumerateArray().ToList() : [];
                var pathParameters = parameters.Where(x => x.GetProperty("in").GetString() == "path").ToList();
                var hasRequiredQuery = parameters.Any(x => x.GetProperty("in").GetString() == "query" && x.TryGetProperty("required", out var r) && r.GetBoolean());

                var concrete = Regex.Replace(path.Name, @"\{([^}]+)\}", match =>
                {
                    var parameter = pathParameters.FirstOrDefault(x => x.GetProperty("name").GetString() == match.Groups[1].Value);
                    var integer = parameter.ValueKind != JsonValueKind.Undefined && parameter.GetProperty("schema").TryGetProperty("type", out var t) && t.GetString() == "integer";
                    return integer ? "999999999" : "matrix-no-such-key";
                });

                result.Add(new Operation(
                    method.Name.ToUpperInvariant(),
                    path.Name,
                    concrete,
                    op.TryGetProperty("security", out var security) && security.GetArrayLength() > 0,
                    op.TryGetProperty("x-roles", out var roles) ? roles.EnumerateArray().Select(x => x.GetString()!).ToArray() : [],
                    HasRequiredFields(op, schemas),
                    pathParameters.Count > 0,
                    hasRequiredQuery));
            }
        }

        return result;
    }

    private static bool HasRequiredFields(JsonElement op, JsonElement schemas)
    {
        if (!op.TryGetProperty("requestBody", out var body)) return false;
        if (!body.TryGetProperty("content", out var content) || !content.TryGetProperty("application/json", out var json) || !json.TryGetProperty("schema", out var schema)) return false;
        if (schema.TryGetProperty("$ref", out var reference))
        {
            var name = reference.GetString()!.Split('/').Last();
            if (!schemas.TryGetProperty(name, out schema)) return false;
        }

        return schema.TryGetProperty("required", out var required) && required.GetArrayLength() > 0;
    }

    // ---- the running stack ---------------------------------------------------------------------------------------------------------------------

    private async Task<Stack> StartAsync(TestScope scope)
    {
        var settings = database.ApiSettings(Path.Combine(scope.Scratch, "files"));
        var created = await ApiProcess.RunAsync("Development", settings, arguments: ["admin", "create", "--email", scope.Email("admin"), "--name", "Matrix admin"]);
        Assert.True(created.ExitCode == 0 && !created.TimedOut, "admin create failed:\n" + created.Output);
        const string marker = "Password (shown once, stored nowhere else): ";
        var adminPassword = created.Output.Split('\n').Select(l => l.Trim()).First(l => l.StartsWith(marker, StringComparison.Ordinal))[marker.Length..];

        var api = await RunningApi.StartAsync("Development", settings);
        var tokens = new Dictionary<string, string>();
        foreach (var (who, role, company) in new[] { ("user", "user", (string?)null), ("employer", "employer", "Matrix Co") })
        {
            var registered = await RawAsync(api.Client, HttpMethod.Post, "/api/v1/auth/register", null, new
            {
                fullName = "Matrix " + who, email = scope.Email(who), password = Password, role, company, industry = "Công nghệ thông tin", acceptTerms = true,
            });
            Assert.True(registered.Status == HttpStatusCode.Created, $"register {who}: {(int)registered.Status} {registered.Body}\n{api.Output}");
        }

        tokens["admin"] = await LoginAsync(api, scope.Email("admin"), adminPassword);
        tokens["user"] = await LoginAsync(api, scope.Email("user"), Password);
        tokens["employer"] = await LoginAsync(api, scope.Email("employer"), Password);
        return new Stack(api, tokens);
    }

    private static async Task<string> LoginAsync(RunningApi api, string email, string password)
    {
        var reply = await RawAsync(api.Client, HttpMethod.Post, "/api/v1/auth/login", null, new { email, password });
        Assert.True(reply.Status == HttpStatusCode.OK, $"login {email}: {(int)reply.Status} {reply.Body}");
        using var json = JsonDocument.Parse(reply.Body);
        return json.RootElement.GetProperty("accessToken").GetString()!;
    }

    private static Task<Reply> SendAsync(Stack stack, Operation op, string? token, bool withBody) =>
        RawAsync(stack.Api.Client, new HttpMethod(op.Method), op.Path, token, withBody && op.Method != "GET" && op.Method != "DELETE" ? new { } : null);

    private static async Task<Reply> RawAsync(HttpClient http, HttpMethod method, string path, string? token, object? body)
    {
        using var request = new HttpRequestMessage(method, path);
        if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body is not null) request.Content = JsonContent.Create(body);
        using var response = await http.SendAsync(request);
        return new Reply(response.StatusCode, await response.Content.ReadAsStringAsync(), response.Content.Headers.ContentType?.ToString());
    }

    /// <summary>Every error is an RFC 7807 problem with a <c>code</c>; with <paramref name="expectedCode"/> it must be that one.</summary>
    private static void Problem(List<string> failures, Operation op, string situation, Reply reply, string? expectedCode = null)
    {
        if (reply.ContentType is null || !reply.ContentType.StartsWith("application/problem+json", StringComparison.Ordinal)) { failures.Add($"{op.Name} ({situation}): answered {(int)reply.Status} as '{reply.ContentType}', expected application/problem+json"); return; }
        try
        {
            using var json = JsonDocument.Parse(reply.Body);
            var code = json.RootElement.TryGetProperty("code", out var c) ? c.GetString() : null;
            if (string.IsNullOrEmpty(code)) failures.Add($"{op.Name} ({situation}): the problem has no code: {Trim(reply.Body)}");
            else if (expectedCode is not null && code != expectedCode) failures.Add($"{op.Name} ({situation}): code '{code}', expected '{expectedCode}'");
        }
        catch (JsonException) { failures.Add($"{op.Name} ({situation}): the error body is not JSON"); }
    }

    private static string Trim(string text) => text.Length <= 160 ? text : text[..160] + "…";
}
