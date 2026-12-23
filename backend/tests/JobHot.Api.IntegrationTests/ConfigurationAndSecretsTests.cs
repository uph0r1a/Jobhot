using System.Security.Cryptography;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// DEP-05 acceptance, on the real API: outside Development it stops at start-up, lists every missing or placeholder setting at once and never prints a
/// configured value. Each case starts the real <c>JobHot.Api</c> build (see <see cref="ApiProcess"/>), so a regression in the composition root, in
/// <c>StartupConfiguration</c> or in the <c>*_FILE</c> secret provider shows up here and not on the first deploy. No database is needed: the database
/// address below is a closed port, and the first test proves the refusal comes before any connection is tried.
/// </summary>
public sealed class ConfigurationAndSecretsTests : IDisposable
{
    private const string Refusal = "The configuration is not usable";
    private readonly string _scratch = Directory.CreateTempSubdirectory("jobhot-dep05-").FullName;

    public void Dispose()
    {
        try { Directory.Delete(_scratch, recursive: true); }
        catch (IOException) { /* a scratch folder that stays behind harms nothing */ }
        catch (UnauthorizedAccessException) { }
    }

    private static string RandomHex(int bytes) => Convert.ToHexString(RandomNumberGenerator.GetBytes(bytes)).ToLowerInvariant();

    private static string Base64(int bytes) => Convert.ToBase64String(RandomNumberGenerator.GetBytes(bytes));

    /// <summary>Every required setting, valid. Tests change one value at a time, so the output can only be about that value.</summary>
    private Dictionary<string, string> Valid() => new()
    {
        ["ConnectionStrings__JobHot"] = $"Server=127.0.0.1;Port=1;Database=jobhot;User ID=jobhot_app;Password=Zq8-{RandomHex(12)}",
        ["Security__HashKey"] = Base64(32),
        ["DataProtection__KeysPath"] = Path.Combine(_scratch, "keys"),
        ["Email__Smtp__Host"] = "smtp.mailgun.org",
        ["Email__Smtp__FromAddress"] = "no-reply@jobhot.vn",
        ["Email__Smtp__SiteUrl"] = "https://jobhot.vn",
    };

    private static void AssertRefused(ApiRun run)
    {
        Assert.False(run.TimedOut, "The API kept running; it should have refused to start.\n" + run.Output);
        Assert.NotEqual(0, run.ExitCode);
    }

    [Fact]
    public async Task Production_refuses_to_start_and_lists_every_problem_at_once()
    {
        var empty = new Dictionary<string, string>();
        foreach (var key in Valid().Keys) empty[key] = "";

        var run = await ApiProcess.RunAsync("Production", empty);

        AssertRefused(run);
        Assert.Contains(Refusal, run.Output);
        Assert.Contains("(6 problems)", run.Output);
        foreach (var setting in new[]
                 {
                     "ConnectionStrings:JobHot", "Security:HashKey", "DataProtection:KeysPath",
                     "Email:Smtp:Host", "Email:Smtp:FromAddress", "Email:Smtp:SiteUrl",
                 })
            Assert.Contains(setting, run.Output);
        Assert.Contains("docs/configuration.md", run.Output);

        // The refusal comes from the configuration check, before the database is touched (its address above is a closed port).
        Assert.DoesNotContain("MySqlConnector", run.Output);
        Assert.DoesNotContain("Unable to connect", run.Output);
    }

    [Fact]
    public async Task The_refusal_never_prints_a_configured_value()
    {
        var token = RandomHex(6);
        var secrets = new Dictionary<string, string>
        {
            // a valid password, so the only database problem is the placeholder host; the password must still stay out of the output
            ["ConnectionStrings__JobHot"] = $"Server=<db host>;Database=jobhot;User ID=canary_user_{token};Password=Canary-{token}-{RandomHex(8)}",
            ["Security__HashKey"] = Base64(16), // decodes to 16 bytes: refused, and the key must not be echoed
            ["Email__Smtp__Host"] = $"smtp-{token}.example.com",
            ["Email__Smtp__FromAddress"] = $"sender-{token}",
            ["Email__Smtp__SiteUrl"] = $"http://{token}.jobhot.vn",
            ["Email__Smtp__User"] = $"mailer-{token}",
        };
        var settings = Valid();
        foreach (var (key, value) in secrets) settings[key] = value;

        var run = await ApiProcess.RunAsync("Production", settings);

        AssertRefused(run);
        Assert.Contains(Refusal, run.Output);
        Assert.Contains("(6 problems)", run.Output);
        foreach (var value in secrets.Values) Assert.DoesNotContain(value, run.Output);
        Assert.DoesNotContain(token, run.Output);
    }

    public static TheoryData<string, string, string> SingleProblems()
    {
        const string connection = "Server=db;Database=jobhot;User ID=jobhot_app";
        return new TheoryData<string, string, string>
        {
            { "ConnectionStrings:JobHot (environment variable ConnectionStrings__JobHot) is not set", "ConnectionStrings__JobHot", "" },
            { "still has a placeholder as its password", "ConnectionStrings__JobHot", $"{connection};Password=CHANGE_ME" },
            { "still has a placeholder as its password", "ConnectionStrings__JobHot", $"{connection};Password=password" },
            { "still has a placeholder as its password", "ConnectionStrings__JobHot", $"{connection};Password=<its password>" },
            { "has no password", "ConnectionStrings__JobHot", connection },
            { "not a valid connection string", "ConnectionStrings__JobHot", "this is not a connection string" },
            { "Security:HashKey (environment variable Security__HashKey) is not set", "Security__HashKey", "" },
            { "is not base64 text", "Security__HashKey", "CHANGE_ME" },
            { "decodes to 16 bytes", "Security__HashKey", Base64(16) },
            { "does not look random", "Security__HashKey", new string('A', 44) },
            { "DataProtection:KeysPath (environment variable DataProtection__KeysPath) is not set", "DataProtection__KeysPath", "" },
            { "Email:Smtp:Host (Email__Smtp__Host) is not set", "Email__Smtp__Host", "" },
            { "reserved documentation name", "Email__Smtp__Host", "smtp.example.com" },
            { "is not set to an e-mail address", "Email__Smtp__FromAddress", "" },
            { "Email:Smtp:SiteUrl (Email__Smtp__SiteUrl) is not set", "Email__Smtp__SiteUrl", "" },
            { "must be an absolute https URL", "Email__Smtp__SiteUrl", "http://jobhot.vn" },
            { "Email:Smtp:User is set but", "Email__Smtp__User", "mailer" },
        };
    }

    [Theory]
    [MemberData(nameof(SingleProblems))]
    public async Task One_bad_setting_is_reported_alone_by_name_and_reason(string expected, string key, string value)
    {
        var settings = Valid();
        settings[key] = value;

        var run = await ApiProcess.RunAsync("Production", settings);

        AssertRefused(run);
        Assert.Contains(Refusal + " (1 problem)", run.Output);
        Assert.Contains(expected, run.Output);
    }

    [Fact]
    public async Task A_secret_given_both_directly_and_as_a_file_is_refused_as_ambiguous()
    {
        var file = Path.Combine(_scratch, "hash_key");
        await File.WriteAllTextAsync(file, Base64(32) + "\n");
        var settings = Valid();
        settings["Security__HashKey_FILE"] = file;

        var run = await ApiProcess.RunAsync("Production", settings);

        AssertRefused(run);
        Assert.Contains("Both Security__HashKey and Security__HashKey_FILE are set", run.Output);
    }

    [Fact]
    public async Task A_secret_file_that_cannot_be_read_is_refused_by_name()
    {
        var settings = Valid();
        settings["Security__HashKey"] = "";
        settings["Security__HashKey_FILE"] = Path.Combine(_scratch, "does-not-exist");

        var run = await ApiProcess.RunAsync("Production", settings);

        AssertRefused(run);
        Assert.Contains("Security__HashKey_FILE points to", run.Output);
    }

    [Fact]
    public async Task A_placeholder_inside_a_secret_file_is_refused_without_printing_it()
    {
        var file = Path.Combine(_scratch, "hash_key");
        await File.WriteAllTextAsync(file, "CHANGE_ME\n");
        var settings = Valid();
        settings["Security__HashKey"] = "";
        settings["Security__HashKey_FILE"] = file;

        var run = await ApiProcess.RunAsync("Production", settings);

        AssertRefused(run);
        Assert.Contains("is not base64 text", run.Output);
        Assert.DoesNotContain("CHANGE_ME", run.Output);
    }
}
