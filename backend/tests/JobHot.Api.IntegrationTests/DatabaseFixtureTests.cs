using System.Net;
using System.Net.Http.Json;
using MySqlConnector;

namespace JobHot.Api.IntegrationTests;

/// <summary>MIG-10: the shared fixture itself. The scratch-server guard needs no database; the rest returns early when <c>JOBHOT_TEST_DB</c> is unset.</summary>
[Collection(DatabaseCollection.Name)]
public sealed class DatabaseFixtureTests(DatabaseFixture database)
{
    [Theory]
    [InlineData("Server=localhost;Database=jobhot;User ID=u;Password=p")]
    [InlineData("Server=127.0.0.1;Port=3307;Database=jobhot;User ID=u;Password=p")]
    [InlineData("Server=::1;Database=jobhot;User ID=u;Password=p")]
    [InlineData("Server=/run/mysqld/mysqld.sock;Database=jobhot;User ID=u;Password=p")]
    public void A_local_server_is_accepted(string connection) => DatabaseFixture.AssertScratchServer(connection, allowRemote: false);

    [Theory]
    [InlineData("Server=db.example.com;Database=jobhot;User ID=u;Password=p")]
    [InlineData("Server=10.0.0.5;Database=jobhot;User ID=u;Password=p")]
    public void A_remote_server_is_refused_unless_allowed(string connection)
    {
        var refused = Assert.Throws<InvalidOperationException>(() => DatabaseFixture.AssertScratchServer(connection, allowRemote: false));
        Assert.DoesNotContain("Password", refused.Message, StringComparison.Ordinal); // the message never repeats the connection string
        DatabaseFixture.AssertScratchServer(connection, allowRemote: true);
    }

    [Fact]
    public void The_committed_patches_are_found_in_the_order_reset_db_applies_them()
    {
        var names = DatabaseFixture.PatchFiles().Select(f => Path.GetFileName(f)!).ToArray();
        Assert.Contains("004_schema_redesign.sql", names);
        Assert.Equal(names.Order(StringComparer.Ordinal).ToArray(), names);
    }

    [Fact]
    public async Task Every_patch_applies_and_applies_again_and_the_tables_the_suite_needs_exist()
    {
        if (!database.Available) return;
        Assert.Equal(DatabaseFixture.PatchFiles().Select(f => Path.GetFileName(f)!).ToArray(), database.AppliedPatches.ToArray());

        // Idempotent: a second run over a database that already has them changes nothing and does not fail.
        Assert.Equal(database.AppliedPatches.ToArray(), (await DatabaseFixture.ApplyPatchesAsync(database.ConnectionString!)).ToArray());

        await using var db = await database.OpenAsync();
        foreach (var table in new[] { "users", "jobs", "applications", "stored_files", "application_messages", "admin_audit_log", "password_resets" })
        {
            await using var cmd = new MySqlCommand("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = @t", db);
            cmd.Parameters.AddWithValue("@t", table);
            Assert.Equal(1L, Convert.ToInt64(await cmd.ExecuteScalarAsync()));
        }
    }

    [Fact]
    public async Task A_scope_removes_the_accounts_it_made_through_the_real_api_and_leaves_other_rows_alone()
    {
        if (!database.Available) return;

        long before = await CountUsersAsync(null);
        string email;
        await using (var scope = new TestScope(database, "mig10"))
        {
            email = scope.Email("seeker");
            using var api = await RunningApi.StartAsync("Development", database.ApiSettings(Path.Combine(scope.Scratch, "files")));
            var reply = await api.Client.PostAsJsonAsync("/api/v1/auth/register", new
            {
                fullName = "MIG-10 scope",
                email,
                password = "Mig10-Test#2026",
                role = "user",
                industry = "Công nghệ thông tin",
                acceptTerms = true,
            });
            Assert.True(reply.StatusCode == HttpStatusCode.Created, $"register answered {(int)reply.StatusCode}\n{api.Output}");
            Assert.Equal(1L, await CountUsersAsync(email));
        }

        Assert.Equal(0L, await CountUsersAsync(email));
        Assert.Equal(before, await CountUsersAsync(null)); // the seed accounts are untouched
    }

    private async Task<long> CountUsersAsync(string? email)
    {
        await using var db = await database.OpenAsync();
        await using var cmd = new MySqlCommand(email is null ? "SELECT COUNT(*) FROM users" : "SELECT COUNT(*) FROM users WHERE email = @e", db);
        if (email is not null) cmd.Parameters.AddWithValue("@e", email);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync());
    }
}
