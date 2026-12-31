using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Testcontainers.MariaDb;

namespace JobHot.Api.ContractTests;

public sealed class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    private const string Password = "throwaway-test-only"; // pragma: allowlist secret
    private MariaDbContainer? _database;

    public static bool Enabled => Environment.GetEnvironmentVariable("JOBHOT_TEST_CONTAINERS") == "1";

    public static string Root { get; } = FindRoot();

    public async Task InitializeAsync()
    {
        if (!Enabled) return;
        _database = new MariaDbBuilder().WithImage("mariadb:10.11").WithUsername("root").WithPassword(Password).Build();
        await _database.StartAsync();

        // The same order as scripts/reset-db.sh: the committed seed with a latin1 client, then every patch by name.
        await ImportAsync(Path.Combine(Root, "backend/db/seed/jobhot.sql"), "latin1", string.Empty);
        foreach (var patch in Directory.GetFiles(Path.Combine(Root, "backend/db"), "*.sql").Order(StringComparer.Ordinal))
            await ImportAsync(patch, "utf8mb4", "jobhot");
    }

    private async Task ImportAsync(string file, string charset, string schema)
    {
        await _database!.CopyAsync(await File.ReadAllBytesAsync(file), "/tmp/import.sql");
        var result = await _database.ExecAsync(["sh", "-c", $"mariadb -uroot -p{Password} --default-character-set={charset} {schema} < /tmp/import.sql"]);
        if (result.ExitCode != 0) throw new InvalidOperationException($"{Path.GetFileName(file)}: {result.Stderr}");
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:JobHot",
            $"Server={_database!.Hostname};Port={_database.GetMappedPublicPort(3306)};Database=jobhot;User ID=root;Password={Password};CharSet=utf8mb4");
        builder.UseSetting("Auth:RequireAdminTwoFactor", "false");
    }

    async Task IAsyncLifetime.DisposeAsync()
    {
        await base.DisposeAsync();
        if (_database is not null) await _database.DisposeAsync();
    }

    private static string FindRoot()
    {
        for (var folder = new DirectoryInfo(AppContext.BaseDirectory); folder is not null; folder = folder.Parent)
            if (File.Exists(Path.Combine(folder.FullName, "docs/api/v1.openapi.json"))) return folder.FullName;
        throw new InvalidOperationException("Repository root not found.");
    }
}
