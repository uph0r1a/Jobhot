using System.Data.Common;
using System.Text.RegularExpressions;

namespace JobHot.Api.Infrastructure;

/// <summary>Which groups of settings <see cref="StartupConfiguration"/> insists on. The operator commands need fewer than the web server.</summary>
[Flags]
public enum StartupChecks
{
    None = 0,

    /// <summary><c>ConnectionStrings:JobHot</c>: present, with a password that is not a placeholder.</summary>
    Database = 1,

    /// <summary><c>Security:HashKey</c>: base64 of 32+ random bytes.</summary>
    HashKey = 2,

    /// <summary><c>DataProtection:KeysPath</c>: a writable directory, so issued tokens survive a restart.</summary>
    KeyRing = 4,

    /// <summary><c>Email:Smtp:*</c>: a real provider and sender, so reset codes are mailed and not written to the log.</summary>
    Mail = 8,

    /// <summary>The operator commands (<c>admin create</c>) talk to the database and hash a password, nothing else.</summary>
    Operator = Database | HashKey,

    /// <summary><c>ErrorTracking:Dsn</c>: empty (tracking off) or a usable https DSN, so a typo is found at start-up and not when the first error goes missing (DEP-22).</summary>
    ErrorTracking = 16,

    Server = Database | HashKey | KeyRing | Mail | ErrorTracking,
}

/// <summary>
/// Refuses to start the API outside Development when a required setting is missing or still holds the placeholder it was copied with
/// (DEP-05). Every problem is reported at once, so one failed start-up is enough to fix a whole environment file. The messages name the
/// setting and the reason and never repeat a value, because the value may be a secret and start-up output ends up in logs.
/// Development is exempt: it may run on defaults and throw-away keys, as before.
/// </summary>
public static class StartupConfiguration
{
    public static IReadOnlyList<string> Problems(IConfiguration configuration, IHostEnvironment environment, StartupChecks checks)
    {
        var problems = new List<string>();
        if (environment.IsDevelopment()) return problems;

        if (checks.HasFlag(StartupChecks.Database)) CheckDatabase(configuration, problems);
        if (checks.HasFlag(StartupChecks.HashKey)) CheckHashKey(configuration, problems);
        if (checks.HasFlag(StartupChecks.KeyRing)) CheckKeyRing(configuration, problems);
        if (checks.HasFlag(StartupChecks.Mail)) CheckMail(configuration, problems);
        if (checks.HasFlag(StartupChecks.ErrorTracking)) CheckErrorTracking(configuration, problems);
        CheckSignIn(configuration, environment, problems);
        return problems;
    }

    public static void EnsureValid(IConfiguration configuration, IHostEnvironment environment, StartupChecks checks)
    {
        var problems = Problems(configuration, environment, checks);
        if (problems.Count == 0) return;

        throw new InvalidOperationException(
            $"The configuration is not usable ({problems.Count} problem{(problems.Count == 1 ? "" : "s")}). The API does not start with a missing or placeholder value:\n" +
            string.Join("\n", problems.Select(p => "  - " + p)) +
            "\nEvery setting, how to generate it and where it goes: docs/configuration.md and .env.example. Values are never printed here.");
    }

    // FEAT-18: Google sign-in is optional; half a configuration would show a button that fails.
    private static void CheckSignIn(IConfiguration configuration, IHostEnvironment environment, List<string> problems)
    {
        var id = configuration["Auth:External:Google:ClientId"];
        var secret = configuration["Auth:External:Google:ClientSecret"];
        if (string.IsNullOrWhiteSpace(id) != string.IsNullOrWhiteSpace(secret))
            problems.Add("Auth:External:Google needs both ClientId and ClientSecret (Auth__External__Google__ClientId, Auth__External__Google__ClientSecret), or neither.");
        else if (!string.IsNullOrWhiteSpace(id) && (Placeholders.LooksLikePlaceholder(id) || Placeholders.LooksLikePlaceholder(secret!)))
            problems.Add("Auth:External:Google still has placeholder values.");
        foreach (var name in new[] { "Facebook", "Zalo" })
        {
            var section = "Auth:External:" + name;
            if (string.IsNullOrWhiteSpace(configuration[section + ":ClientId"]) != string.IsNullOrWhiteSpace(configuration[section + ":ClientSecret"]))
                problems.Add(section + " needs both ClientId and ClientSecret, or neither.");
            if (environment.IsProduction() && (!string.IsNullOrWhiteSpace(configuration[section + ":TokenEndpoint"]) || !string.IsNullOrWhiteSpace(configuration[section + ":ProfileEndpoint"])))
                problems.Add(section + " endpoints cannot be overridden in Production.");
        }

        if (!environment.IsProduction()) return;
        if (!string.IsNullOrWhiteSpace(configuration["Auth:External:Google:AuthorizationEndpoint"]) || !string.IsNullOrWhiteSpace(configuration["Auth:External:Google:TokenEndpoint"]))
            problems.Add("Auth:External:Google endpoints cannot be overridden in Production.");
        if (string.Equals(configuration["Auth:RequireAdminTwoFactor"], "false", StringComparison.OrdinalIgnoreCase))
            problems.Add("Auth:RequireAdminTwoFactor cannot be false in Production.");
    }

    // ---- the checks ----------------------------------------------------------------------------------------------------

    private static void CheckDatabase(IConfiguration configuration, List<string> problems)
    {
        const string name = "ConnectionStrings:JobHot (environment variable ConnectionStrings__JobHot)";
        var value = configuration.GetConnectionString("JobHot");
        if (string.IsNullOrWhiteSpace(value))
        {
            problems.Add($"{name} is not set. Use the application's own database account, for example \"Server=db;Database=jobhot;User ID=jobhot_app;Password=<its password>\".");
            return;
        }

        var builder = new DbConnectionStringBuilder();
        try
        {
            builder.ConnectionString = value;
        }
        catch (ArgumentException)
        {
            problems.Add($"{name} is not a valid connection string (expected key=value pairs separated by semicolons).");
            return;
        }

        var password = Pick(builder, "password", "pwd");
        if (string.IsNullOrEmpty(password)) problems.Add($"{name} has no password. The database account of a deployed API needs one.");
        else if (Placeholders.LooksLikePlaceholder(password)) problems.Add($"{name} still has a placeholder as its password (CHANGE_ME, <…>, an unfilled ${{VAR}} or a common weak word such as password). Set the real one.");

        if (Placeholders.LooksLikePlaceholder(Pick(builder, "server", "host", "data source")))
            problems.Add($"{name} has no server name, or a placeholder in its place.");
    }

    private static void CheckHashKey(IConfiguration configuration, List<string> problems)
    {
        const string name = "Security:HashKey (environment variable Security__HashKey)";
        var value = configuration["Security:HashKey"];
        if (string.IsNullOrWhiteSpace(value))
        {
            problems.Add($"{name} is not set. Generate one with `openssl rand -base64 32`.");
            return;
        }

        byte[] key;
        try
        {
            key = Convert.FromBase64String(value);
        }
        catch (FormatException)
        {
            problems.Add($"{name} is not base64 text (is a placeholder still in its place?). Generate one with `openssl rand -base64 32`.");
            return;
        }

        if (key.Length < 32) problems.Add($"{name} decodes to {key.Length} bytes; it needs at least 32. Generate one with `openssl rand -base64 32`.");
        else if (key.Distinct().Count() < 8) problems.Add($"{name} does not look random (it uses only a few distinct byte values, as a filler such as AAAA… would). Generate one with `openssl rand -base64 32`.");
    }

    private static void CheckKeyRing(IConfiguration configuration, List<string> problems)
    {
        const string name = "DataProtection:KeysPath (environment variable DataProtection__KeysPath)";
        var path = configuration["DataProtection:KeysPath"];
        if (string.IsNullOrWhiteSpace(path))
        {
            problems.Add($"{name} is not set. Without a persistent key ring every issued sign-in token stops working at each restart and a second instance cannot read the first one's tokens. Point it at a directory on a volume.");
            return;
        }

        try
        {
            Directory.CreateDirectory(path);
            var probe = Path.Combine(path, $".write-test-{Guid.NewGuid():N}");
            File.WriteAllText(probe, "ok");
            File.Delete(probe);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException or ArgumentException)
        {
            problems.Add($"{name} is \"{path}\", which the API cannot create or write to ({ex.GetType().Name}). Mount a volume there that the container's user may write.");
        }
    }

    private static void CheckMail(IConfiguration configuration, List<string> problems)
    {
        const string prefix = "Email:Smtp:";
        string? Get(string key) => configuration[prefix + key];
        string Env(string key) => "Email__Smtp__" + key;

        var host = Get("Host");
        if (string.IsNullOrWhiteSpace(host))
            problems.Add($"{prefix}Host ({Env("Host")}) is not set. Without a mail server the password-reset codes would be written to the log instead of being sent.");
        else if (Placeholders.LooksLikePlaceholder(host) || Placeholders.IsReservedHost(host))
            problems.Add($"{prefix}Host ({Env("Host")}) is a placeholder or a reserved documentation name (example.com, *.example, *.invalid). Use the real mail server.");

        var from = Get("FromAddress");
        var at = from?.LastIndexOf('@') ?? -1;
        if (string.IsNullOrWhiteSpace(from) || at < 1 || at == from.Length - 1)
            problems.Add($"{prefix}FromAddress ({Env("FromAddress")}) is not set to an e-mail address. Use a dedicated sender on your own domain.");
        else if (Placeholders.LooksLikePlaceholder(from) || Placeholders.IsReservedHost(from[(at + 1)..]))
            problems.Add($"{prefix}FromAddress ({Env("FromAddress")}) is a placeholder or a reserved documentation domain. Use a dedicated sender on your own domain.");

        var site = Get("SiteUrl");
        if (string.IsNullOrWhiteSpace(site))
            problems.Add($"{prefix}SiteUrl ({Env("SiteUrl")}) is not set. It is the public address that e-mail links point to, for example https://jobhot.vn.");
        else if (!Uri.TryCreate(site, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
            problems.Add($"{prefix}SiteUrl ({Env("SiteUrl")}) must be an absolute https URL.");
        else if (Placeholders.LooksLikePlaceholder(site) || Placeholders.IsReservedHost(uri.Host))
            problems.Add($"{prefix}SiteUrl ({Env("SiteUrl")}) is a placeholder or a reserved documentation domain. Use the real public address.");

        var user = Get("User");
        var password = Get("Password");
        if (!string.IsNullOrEmpty(user) && string.IsNullOrEmpty(password))
            problems.Add($"{prefix}User is set but {prefix}Password ({Env("Password")}) is not.");
        else if (!string.IsNullOrEmpty(password) && Placeholders.LooksLikePlaceholder(password))
            problems.Add($"{prefix}Password ({Env("Password")}) is still a placeholder. Set the real one.");
    }

    private static void CheckErrorTracking(IConfiguration configuration, List<string> problems)
    {
        var dsn = configuration["ErrorTracking:Dsn"];
        if (string.IsNullOrWhiteSpace(dsn)) return; // off is a valid choice
        if (!JobHot.Api.ErrorTracking.SentryDsn.TryParse(dsn, out _, out var why))
            problems.Add($"ErrorTracking:Dsn (environment variable ErrorTracking__Dsn) {why}. Copy the DSN of the project from the tracker (https://<key>@<host>/<project id>), or leave it empty to switch error tracking off.");
    }

    private static string? Pick(DbConnectionStringBuilder builder, params string[] keys)
    {
        foreach (var key in keys)
            if (builder.TryGetValue(key, out var value) && value is string text) return text;
        return null;
    }
}

/// <summary>What counts as "still the value it was copied with".</summary>
public static partial class Placeholders
{
    private static readonly HashSet<string> WeakValues = new(StringComparer.OrdinalIgnoreCase)
    {
        "password", "passw0rd", "secret", "admin", "root", "test", "changeit", "12345678", "123456", "jobhot",
    };

    // CHANGE_ME, replace-me, your-password, TODO, xxxx ... as whole words, so a random secret that happens to contain "todo" is not refused.
    [GeneratedRegex(@"(?<![a-z0-9])(change[-_ ]?me|replace[-_ ]?me|your[-_ ]?(password|secret|key)|placeholder|todo|fixme|x{4,})(?![a-z0-9])", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex PlaceholderWords();

    // ${DB_PASSWORD} or {{ db_password }} left in by a template nobody filled in. Only these well-formed shapes: a random password may contain "$(" or "{{" by chance.
    [GeneratedRegex(@"\$\{[A-Za-z_][A-Za-z0-9_]*(:-[^}]*)?\}|\{\{\s*[A-Za-z_.]+\s*\}\}", RegexOptions.CultureInvariant)]
    private static partial Regex UnfilledTemplate();

    public static bool LooksLikePlaceholder(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return true;

        var text = value.Trim();

        // The whole value is a bracketed instruction such as <generate: openssl rand -base64 32> or <its password>. Only the whole value: a generated password
        // full of punctuation may well contain both characters.
        if (text.Length > 2 && text[0] == '<' && text[^1] == '>' && text.IndexOfAny(['<', '>'], 1, text.Length - 2) < 0) return true;

        return UnfilledTemplate().IsMatch(text) || WeakValues.Contains(text) || PlaceholderWords().IsMatch(text);
    }

    /// <summary>Names reserved for documentation and tests (RFC 2606 / 6761): mail or links to them can never work.</summary>
    public static bool IsReservedHost(string host)
    {
        var name = host.Trim().TrimEnd('.').ToLowerInvariant();
        foreach (var reserved in new[] { "example", "invalid" })
            if (name == reserved || name.EndsWith("." + reserved, StringComparison.Ordinal)) return true;
        foreach (var domain in new[] { "example.com", "example.net", "example.org" })
            if (name == domain || name.EndsWith("." + domain, StringComparison.Ordinal)) return true;
        return false;
    }
}

/// <summary>
/// Docker / Compose secrets (DEP-05): <c>Security__HashKey_FILE=/run/secrets/hash_key</c> makes the API read <c>Security:HashKey</c> from that file, so
/// the secret never sits in the environment of the container, in <c>docker inspect</c> or in a process listing. Only names that contain <c>__</c>
/// (a configuration path) are treated this way; the other <c>*_FILE</c> variables, such as the database image's <c>MARIADB_PASSWORD_FILE</c>, are not ours.
/// Setting both <c>X</c> and <c>X_FILE</c> is refused as ambiguous. The file's trailing newline is dropped (<c>echo</c> adds one); nothing else is trimmed.
/// </summary>
public static class FileSecrets
{
    public const string Suffix = "_FILE";

    public static IConfigurationBuilder AddFileSecrets(this IConfigurationBuilder builder) =>
        builder.AddFileSecrets(ReadEnvironment(), path => File.ReadAllText(path));

    public static IConfigurationBuilder AddFileSecrets(this IConfigurationBuilder builder, IReadOnlyDictionary<string, string?> environment, Func<string, string> readFile)
    {
        var resolved = Resolve(environment, readFile);
        return resolved.Count == 0 ? builder : builder.AddInMemoryCollection(resolved);
    }

    internal static Dictionary<string, string?> Resolve(IReadOnlyDictionary<string, string?> environment, Func<string, string> readFile)
    {
        var result = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        foreach (var (name, path) in environment)
        {
            if (!name.EndsWith(Suffix, StringComparison.Ordinal) || !name.Contains("__", StringComparison.Ordinal) || string.IsNullOrEmpty(path)) continue;

            var plain = name[..^Suffix.Length];
            if (environment.TryGetValue(plain, out var direct) && !string.IsNullOrEmpty(direct))
                throw new InvalidOperationException($"Both {plain} and {name} are set. Use one of them: the value itself, or the path of a file that holds it.");

            string content;
            try
            {
                content = readFile(path);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
            {
                throw new InvalidOperationException($"{name} points to \"{path}\", which cannot be read ({ex.GetType().Name}).");
            }

            result[plain.Replace("__", ":", StringComparison.Ordinal)] = content.TrimEnd('\r', '\n');
        }

        return result;
    }

    private static Dictionary<string, string?> ReadEnvironment()
    {
        var map = new Dictionary<string, string?>(StringComparer.Ordinal);
        foreach (System.Collections.DictionaryEntry entry in Environment.GetEnvironmentVariables())
            if (entry.Key is string key) map[key] = entry.Value as string;
        return map;
    }
}
