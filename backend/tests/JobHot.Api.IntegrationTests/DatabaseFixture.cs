using System.Security.Cryptography;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>
/// The disposable database the integration cases share (MIG-10). It is a scratch MariaDB named by <c>JOBHOT_TEST_DB</c> (made by
/// <c>scripts/reset-db.sh</c>, or the service container in CI). Once per run it checks that the server is local, applies every committed
/// <c>backend/db/*.sql</c> patch in name order (they are idempotent, so a database that already has them is unchanged), and hands out
/// <see cref="TestScope"/>s. A case cannot roll back across the process boundary of the real API, so each scope names its rows with a unique
/// e-mail prefix and removes them when it is disposed, whatever the outcome.
/// Without the variable a case returns early (xUnit 2.9 cannot skip at run time) unless <c>JOBHOT_REQUIRE_TEST_DB</c> is <c>1</c> or <c>true</c>,
/// as it is in CI (NEW-197): then the fixture throws, so the suite cannot pass by doing nothing.
/// </summary>
public sealed class DatabaseFixture : IAsyncLifetime
{
    public const string ConnectionVariable = "JOBHOT_TEST_DB";
    public const string RequireVariable = "JOBHOT_REQUIRE_TEST_DB";
    public const string AllowRemoteVariable = "JOBHOT_TEST_DB_ALLOW_REMOTE";

    /// <summary>The scratch database's connection string, or null when <c>JOBHOT_TEST_DB</c> is unset (and not required).</summary>
    public string? ConnectionString { get; private set; }

    /// <summary>False when the cases should return early.</summary>
    public bool Available => ConnectionString is not null;

    /// <summary>The patch files applied at start-up, in the order they ran.</summary>
    public IReadOnlyList<string> AppliedPatches { get; private set; } = [];

    public async Task InitializeAsync()
    {
        var value = Environment.GetEnvironmentVariable(ConnectionVariable);
        if (string.IsNullOrWhiteSpace(value))
        {
            if (IsTrue(Environment.GetEnvironmentVariable(RequireVariable)))
                throw new InvalidOperationException($"{ConnectionVariable} is not set but {RequireVariable} is: the database-backed cases must not pass by doing nothing.");
            return;
        }

        AssertScratchServer(value, IsTrue(Environment.GetEnvironmentVariable(AllowRemoteVariable)));
        AppliedPatches = await ApplyPatchesAsync(value);
        ConnectionString = value;
    }

    public Task DisposeAsync() => Task.CompletedTask;

    public async Task<MySqlConnection> OpenAsync()
    {
        var connection = new MySqlConnection(ConnectionString ?? throw new InvalidOperationException($"{ConnectionVariable} is not set."));
        await connection.OpenAsync();
        return connection;
    }

    /// <summary>
    /// The settings a real API process needs against this database (see <see cref="ApiProcess"/>): the connection, a fresh hash key, a storage folder,
    /// and rate limits high enough that one process and one address do not trip them. Add or replace entries in the returned dictionary.
    /// </summary>
    public Dictionary<string, string> ApiSettings(string storagePath) => new()
    {
        ["ConnectionStrings__JobHot"] = ConnectionString ?? throw new InvalidOperationException($"{ConnectionVariable} is not set."),
        ["Security__HashKey"] = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)),
        ["Storage__Path"] = storagePath,
        ["RateLimiting__AuthPermitsPerMinute"] = "1000",
        ["RateLimiting__RegisterPermitsPerHour"] = "1000",
        ["RateLimiting__GeneralPermitsPerMinute"] = "10000",
        ["RateLimiting__SearchPermitsPerMinute"] = "10000",
    };

    /// <summary>The patch files of this checkout, in the order <c>scripts/reset-db.sh</c> applies them (<c>backend/db/*.sql</c>, by name).</summary>
    public static IReadOnlyList<string> PatchFiles()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            if (!File.Exists(Path.Combine(dir.FullName, "JobHot.slnx"))) continue;
            var folder = Path.Combine(dir.FullName, "db");
            if (!Directory.Exists(folder)) break;
            var files = Directory.GetFiles(folder, "*.sql").Order(StringComparer.Ordinal).ToList();
            return files.Count > 0 ? files : throw new FileNotFoundException($"No *.sql patches in {folder}.");
        }

        throw new DirectoryNotFoundException("backend/db was not found above the test output folder.");
    }

    /// <summary>Applies every patch in order and returns their file names. Safe to run again: the patches are idempotent.</summary>
    public static async Task<IReadOnlyList<string>> ApplyPatchesAsync(string connectionString)
    {
        var applied = new List<string>();
        await using var db = new MySqlConnection(connectionString);
        await db.OpenAsync();
        foreach (var file in PatchFiles())
        {
            await using var cmd = new MySqlCommand(await File.ReadAllTextAsync(file), db) { CommandTimeout = 120 };
            try
            {
                await cmd.ExecuteNonQueryAsync();
            }
            catch (MySqlException exception)
            {
                throw new InvalidOperationException($"Patch {Path.GetFileName(file)} failed: {exception.Message}", exception);
            }

            applied.Add(Path.GetFileName(file));
        }

        return applied;
    }

    /// <summary>
    /// Refuses a server that is not on this machine: the scratch database is written to and cleaned up by the tests, so shared or staging data must
    /// never be reachable from them. <paramref name="allowRemote"/> is for a CI service container that is not on localhost.
    /// </summary>
    public static void AssertScratchServer(string connectionString, bool allowRemote)
    {
        var server = new MySqlConnectionStringBuilder(connectionString).Server.Trim();
        var local = server.Length == 0 || server is "." or "::1" || server.Equals("localhost", StringComparison.OrdinalIgnoreCase) || server.StartsWith("127.", StringComparison.Ordinal)
                    || server.StartsWith('/'); // a unix socket path
        if (!local && !allowRemote)
            throw new InvalidOperationException($"{ConnectionVariable} points at '{server}', which is not this machine. Use a local scratch database, or set {AllowRemoteVariable}=1 for a throw-away CI service.");
    }

    private static bool IsTrue(string? value) => value is "1" || string.Equals(value, "true", StringComparison.OrdinalIgnoreCase);
}

/// <summary>The fixture shared by every case class that needs the scratch database.</summary>
[CollectionDefinition(Name)]
public sealed class DatabaseCollection : ICollectionFixture<DatabaseFixture>
{
    public const string Name = "Scratch database";
}

/// <summary>
/// One case's footprint in the scratch database. Every e-mail it hands out starts with <c>{prefix}-{token}-</c>, and <see cref="DisposeAsync"/> removes
/// the accounts with that prefix and everything that hangs off them (files, applications, postings, audit rows). Cases that are not yet running
/// are untouched, and the seed data is never matched.
/// </summary>
public sealed class TestScope : IAsyncDisposable
{
    private readonly DatabaseFixture _database;
    private readonly string _prefix;

    public TestScope(DatabaseFixture database, string prefix)
    {
        _database = database;
        _prefix = prefix;
        Token = Convert.ToHexString(RandomNumberGenerator.GetBytes(5)).ToLowerInvariant();
        Scratch = Directory.CreateTempSubdirectory($"jobhot-{prefix}-").FullName;
    }

    /// <summary>Ten hex characters that make this scope's e-mail addresses unique.</summary>
    public string Token { get; }

    /// <summary>A temporary folder for the API's file storage; removed with the scope.</summary>
    public string Scratch { get; }

    public string Email(string who) => $"{_prefix}-{Token}-{who}@example.com";

    public async ValueTask DisposeAsync()
    {
        try
        {
            if (_database.Available) await RemoveRowsAsync();
        }
        finally
        {
            try { Directory.Delete(Scratch, recursive: true); }
            catch (IOException) { /* a scratch folder that stays behind harms nothing */ }
            catch (UnauthorizedAccessException) { }
        }
    }

    private async Task RemoveRowsAsync()
    {
        await using var db = await _database.OpenAsync();
        var pattern = $"{_prefix}-{Token}-%@example.com";
        const string owned = "(SELECT id FROM users WHERE email LIKE @p)";
        foreach (var sql in new[]
                 {
                     $"DELETE FROM admin_audit_log WHERE admin_id IN {owned}",
                     $"DELETE FROM applications WHERE user_id IN {owned} OR job_id IN (SELECT id FROM jobs WHERE employer_id IN {owned} OR company_id IN (SELECT id FROM employers WHERE user_id IN {owned}))",
                     $"DELETE FROM jobs WHERE employer_id IN {owned} OR company_id IN (SELECT id FROM employers WHERE user_id IN {owned})",
                     $"DELETE FROM stored_files WHERE owner_user_id IN {owned}",
                     "DELETE FROM users WHERE email LIKE @p",
                 })
        {
            await using var cmd = new MySqlCommand(sql, db);
            cmd.Parameters.AddWithValue("@p", pattern);
            await cmd.ExecuteNonQueryAsync();
        }
    }
}
