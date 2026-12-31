using System.Net.Http.Json;
using System.Text.Json;

namespace JobHot.Api.ContractTests;

public sealed class ContractTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private static OpenApiContract Load() =>
        new(JsonDocument.Parse(File.ReadAllText(Path.Combine(ApiFactory.Root, "docs/api/v1.openapi.json"))).RootElement);

    /// <summary>Every GET without a path parameter, as a guest: public ones answer with their schema, the rest with a declared refusal.</summary>
    [Fact]
    public async Task Every_parameterless_get_keeps_its_contract()
    {
        if (!ApiFactory.Enabled) return;
        var contract = Load();
        using var client = api.CreateClient();
        var failures = new List<string>();
        var succeeded = 0;

        foreach (var path in contract.Paths.EnumerateObject())
        {
            if (path.Name.Contains('{', StringComparison.Ordinal) || path.Name.Contains("/auth/external", StringComparison.Ordinal)
                || !path.Value.TryGetProperty("get", out var operation)) continue;

            using var response = await client.GetAsync(new Uri(path.Name, UriKind.Relative));
            var status = (int)response.StatusCode;
            if (status >= 500) failures.Add($"GET {path.Name}: {status}");
            if (status == 200) succeeded++;
            failures.AddRange(contract.Check(operation, status, await response.Content.ReadAsStringAsync()).Select(p => $"GET {path.Name}: {p}"));
        }

        Assert.Empty(failures);
        Assert.True(succeeded >= 3, $"Only {succeeded} routes answered 200: is the database seeded?");
    }

    [Fact]
    public async Task A_new_account_can_sign_in_and_read_its_own_data_by_contract()
    {
        if (!ApiFactory.Enabled) return;
        var contract = Load();
        using var client = api.CreateClient();
        var email = $"contract-{Guid.NewGuid():N}@jobhot.test";
        const string password = "Contract#12345"; // pragma: allowlist secret

        var register = contract.Paths.GetProperty("/api/v1/auth/register").GetProperty("post");
        using var created = await client.PostAsJsonAsync("/api/v1/auth/register", new { fullName = "Contract Test", email, password, role = "user", acceptTerms = true });
        Assert.True(created.IsSuccessStatusCode, await created.Content.ReadAsStringAsync());
        Assert.Empty(contract.Check(register, (int)created.StatusCode, await created.Content.ReadAsStringAsync()));

        var login = contract.Paths.GetProperty("/api/v1/auth/login").GetProperty("post");
        using var signedIn = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password });
        var body = await signedIn.Content.ReadAsStringAsync();
        Assert.True(signedIn.IsSuccessStatusCode, body);
        Assert.Empty(contract.Check(login, (int)signedIn.StatusCode, body));

        using var parsed = JsonDocument.Parse(body);
        client.DefaultRequestHeaders.Authorization = new("Bearer", parsed.RootElement.GetProperty("accessToken").GetString());
        const string path = "/api/v1/me/notifications/";
        using var mine = await client.GetAsync(new Uri(path, UriKind.Relative));
        Assert.Equal(200, (int)mine.StatusCode);
        Assert.Empty(contract.Check(contract.Paths.GetProperty(path).GetProperty("get"), 200, await mine.Content.ReadAsStringAsync()));
    }
}
