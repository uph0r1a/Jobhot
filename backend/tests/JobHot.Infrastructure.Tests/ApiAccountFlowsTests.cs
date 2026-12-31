using System.Security.Cryptography;
using JobHot.Application.Abstractions;
using JobHot.Application.Files;
using JobHot.Domain;
using JobHot.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using MySqlConnector;

namespace JobHot.Infrastructure.Tests;

/// <summary>
/// DEP-06 on a disposable MariaDB: the production repositories run every write flow as the API's own account, which may only SELECT, INSERT, UPDATE and
/// DELETE on <c>jobhot</c> (<c>deploy/migrate/migrate.sh</c> grants exactly that). Needs <c>JOBHOT_TEST_API_DB</c>, the connection string of that account on a
/// scratch database made by <c>scripts/reset-db.sh</c> and then <c>the deploy's `deploy/migrate/migrate.sh` (which `scripts/check-api-account.sh` runs on a scratch server)</c>; returns early when it is unset, like <see cref="MessageTests"/>.
/// The account cannot roll back across the admin repository's own transaction, so the case works on rows with a unique e-mail prefix and deletes them at the end
/// with the same account (which proves DELETE as well). Production rollout is separate and not touched by this test.
/// </summary>
public sealed class ApiAccountFlowsTests
{
    private static readonly string[] Forbidden = ["CREATE TABLE zz_dep06 (a INT)", "ALTER TABLE users ADD COLUMN zz_dep06 INT", "DROP TABLE categories", "TRUNCATE TABLE categories", "CREATE INDEX zz_dep06 ON categories (name)"];

    [Fact]
    public async Task Registration_profile_files_application_reset_and_admin_changes_work_with_only_the_documented_grants()
    {
        var connection = Environment.GetEnvironmentVariable("JOBHOT_TEST_API_DB");
        if (string.IsNullOrWhiteSpace(connection)) return;
        var ct = CancellationToken.None;

        // 1. The account is what the deploy documents: DML on jobhot and nothing else.
        await using (var raw = new MySqlConnection(connection))
        {
            await raw.OpenAsync(ct);
            var grants = new List<string>();
            await using (var show = new MySqlCommand("SHOW GRANTS FOR CURRENT_USER()", raw))
            await using (var reader = await show.ExecuteReaderAsync(ct))
                while (await reader.ReadAsync(ct)) grants.Add(reader.GetString(0));
            var privileges = grants.Where(g => !g.StartsWith("GRANT USAGE ON *.*", StringComparison.Ordinal)).ToList();
            var single = Assert.Single(privileges);
            Assert.StartsWith("GRANT SELECT, INSERT, UPDATE, DELETE ON `", single, StringComparison.Ordinal);
            Assert.DoesNotContain("GRANT OPTION", string.Join(' ', grants), StringComparison.Ordinal);

            foreach (var statement in Forbidden)
            {
                await using var ddl = new MySqlCommand(statement, raw);
                await Assert.ThrowsAsync<MySqlException>(() => ddl.ExecuteNonQueryAsync(ct));
            }
        }

        var options = new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(connection, ServerVersion.AutoDetect(connection)).Options;
        await using var db = new JobHotDbContext(options);
        var token = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(4));
        string Email(string who) => $"dep06-{token}-{who}@example.com";
        string Key() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
        NewStoredFile NewFile(string kind, string type) => new(kind, Key(), kind + ".bin", type, 10, new string('e', 64));
        var now = DateTime.UtcNow;
        var prefix = $"dep06-{token}-";

        try
        {
            var users = new EfUserRepository(db);
            var admin = new EfAdminRepository(db);

            // 2. Registration: a user row, its employer row and an avatar metadata row in one SaveChanges, then the owner back-fill update.
            var employerId = await users.CreateAsync(new NewUser("DEP-06 employer", Email("employer"), "hash", UserRole.Employer, "Công nghệ thông tin", "DEP-06 Co", NewFile(FileKinds.Avatar, "image/png")), ct);
            var seekerId = await users.CreateAsync(new NewUser("DEP-06 seeker", Email("seeker"), "hash", UserRole.User, null, null, null), ct);
            Assert.NotNull(employerId);
            Assert.NotNull(seekerId);
            Assert.Null(await users.CreateAsync(new NewUser("again", Email("seeker"), "hash", UserRole.User, null, null, null), ct)); // the duplicate key is an answer, not a privilege error
            db.ChangeTracker.Clear();

            // 3. Profile files: two metadata rows inserted and the user's links updated.
            Assert.True(await users.UpdateSeekerProfileAsync(seekerId.Value, new SeekerProfileUpdate("DEP-06 seeker", null, null, null, null, null, null, null, null, null, null), ct));
            Assert.True(await users.AttachFileAsync(seekerId.Value, NewFile(FileKinds.Avatar, "image/png"), ct));
            Assert.True(await users.AttachFileAsync(seekerId.Value, NewFile(FileKinds.Cv, "application/pdf"), ct));
            db.ChangeTracker.Clear();
            Assert.Equal(2, await db.StoredFiles.CountAsync(f => f.OwnerUserId == seekerId, ct));

            // 4. A posting and an application: insert, approve, apply (the CV link is copied), duplicate refused.
            var companyId = await db.Employers.Where(e => e.UserId == employerId).Select(e => e.Id).SingleAsync(ct);
            var job = new JobEntity { Title = "DEP-06 job", Company = "DEP-06 Co", Location = "Hà Nội", WorkType = "Full-time", Level = "Junior", CompanyId = companyId };
            db.Jobs.Add(job);
            await db.SaveChangesAsync(ct);
            var jobId = job.Id;
            db.ChangeTracker.Clear();
            Assert.Equal(AdminOutcome.Done, await admin.ApproveJobAsync(jobId, ct));
            Assert.Equal(AdminOutcome.AlreadyActive, await admin.ApproveJobAsync(jobId, ct));
            var applications = new EfApplicationRepository(db);
            Assert.True(await applications.TryCreateAsync(seekerId.Value, jobId, ct));
            Assert.False(await applications.TryCreateAsync(seekerId.Value, jobId, ct));
            db.ChangeTracker.Clear();
            Assert.NotNull(await db.Applications.Where(a => a.UserId == seekerId && a.JobId == jobId).Select(a => a.CvFileId).SingleAsync(ct));

            // 5. Password reset: request, wrong guess, verify, consume, set the password.
            var resets = new EfPasswordResetRepository(db);
            await resets.CreateAsync(new NewPasswordReset(Email("seeker"), "otp-hash", now.AddMinutes(10), now), ct);
            var open = await resets.FindOpenOtpAsync(Email("seeker"), now, ct);
            Assert.NotNull(open);
            Assert.Equal(1, await resets.RecordFailedAttemptAsync(open.Id, ct));
            Assert.True(await resets.TryMarkVerifiedAsync(open.Id, "token-hash-" + token, now.AddMinutes(10), now, ct));
            Assert.NotNull(await resets.FindByResetTokenAsync("token-hash-" + token, ct));
            Assert.True(await resets.TryConsumeAsync(open.Id, now, ct));
            Assert.False(await resets.TryConsumeAsync(open.Id, now, ct)); // single use
            Assert.True(await users.SetPasswordAsync(Email("seeker"), "new-hash", new DateTime(now.Year, now.Month, now.Day, now.Hour, now.Minute, now.Second, DateTimeKind.Utc), ct));

            // 6. Admin changes: user, job, category (add, rename, delete), the audit row, then the job and the employer account.
            Assert.Equal(AdminOutcome.Done, await admin.UpdateUserAsync(seekerId.Value, new AdminUserUpdate("DEP-06 renamed", null, null, UserStatus.Suspended), ct));
            Assert.Equal(AdminOutcome.Done, await admin.UpdateJobAsync(jobId, new AdminJobUpdate(JobStatus.Closed, "DEP-06 job 2", null, null, true, null), ct));
            var categoryId = await admin.AddCategoryAsync("DEP-06 " + token, "🧪", ct);
            Assert.NotNull(categoryId);
            Assert.Equal(AdminOutcome.Done, await admin.UpdateCategoryAsync(categoryId.Value, "DEP-06 " + token + " b", "🧪", ct));
            Assert.Equal(AdminOutcome.Done, await admin.DeleteCategoryAsync(categoryId.Value, null, ct));
            await new EfAuditLog(db).RecordAsync(new AuditEntry(1, "dep06." + token, "job", jobId, "DEP-06 job", null, now), ct);
            Assert.Equal(AdminOutcome.Done, await admin.DeleteJobAsync(jobId, ct));
            Assert.Equal(AdminOutcome.Done, await admin.DeleteUserAsync(employerId.Value, ct)); // closes postings and deletes inside its own transaction
        }
        finally
        {
            // Hard delete with the same account: applications and files first (the links are SET NULL / CASCADE in the schema), then the users.
            db.ChangeTracker.Clear();
            await db.AdminAudit.Where(a => a.Action == "dep06." + token).ExecuteDeleteAsync(ct);
            var seekerEmail = Email("seeker"); // a local function cannot be called inside an expression tree
            await db.PasswordResets.Where(r => r.Email == seekerEmail).ExecuteDeleteAsync(ct);
            await db.Applications.Where(a => db.Users.Any(u => u.Id == a.UserId && u.Email.StartsWith(prefix))).ExecuteDeleteAsync(ct);
            await db.Jobs.Where(j => j.Title.StartsWith("DEP-06 job")).ExecuteDeleteAsync(ct);
            await db.StoredFiles.Where(f => f.OwnerUserId != null && db.Users.Any(u => u.Id == f.OwnerUserId && u.Email.StartsWith(prefix))).ExecuteDeleteAsync(ct);
            await db.Users.Where(u => u.Email.StartsWith(prefix)).ExecuteDeleteAsync(ct);
        }
    }
}
