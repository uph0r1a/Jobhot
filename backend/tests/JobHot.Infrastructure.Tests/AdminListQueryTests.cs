using JobHot.Application.Abstractions;
using JobHot.Domain;
using JobHot.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Tests;

/// <summary>
/// UI-13 on a real MariaDB: the sort and search of the admin lists and the monthly activity counts, which the harness only imitates. Every test inserts its own rows
/// inside a transaction that is never committed. Needs the scratch database from <c>scripts/reset-db.sh</c> in <c>JOBHOT_TEST_DB</c> and returns early when it is unset.
/// </summary>
public sealed class AdminListQueryTests
{
    private const string Mark = "ui13mark";
    private static readonly CancellationToken Ct = CancellationToken.None;

    private static JobHotDbContext? Open()
    {
        var connection = Environment.GetEnvironmentVariable("JOBHOT_TEST_DB");
        if (string.IsNullOrWhiteSpace(connection)) return null;
        var options = new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(connection, ServerVersion.AutoDetect(connection)).Options;
        return new JobHotDbContext(options);
    }

    private static UserEntity Person(string name, string email) => new()
    {
        FullName = $"{name} {Mark}", Email = email, PasswordHash = "x", Role = UserRole.User, Status = UserStatus.Active,
    };

    private static JobEntity Posting(string title, string company) => new()
    {
        Title = $"{title} {Mark}", Company = company, Location = "Hà Nội", WorkType = "Full-time", Level = "Senior",
        CompanyId = 1, CategoryId = 1, Status = JobStatus.Pending,
    };

    [Fact]
    public async Task Users_and_jobs_sort_by_the_chosen_column()
    {
        await using var db = Open();
        if (db is null) return;
        await using var tx = await db.Database.BeginTransactionAsync(Ct);
        var first = Person("Anh", $"z-{Mark}@example.test");
        db.Users.AddRange(first, Person("Binh", $"a-{Mark}@example.test"));
        var popular = Posting("Alpha", "Zulu");
        db.Jobs.AddRange(popular, Posting("Beta", "Acme"));
        await db.SaveChangesAsync(Ct);
        db.Applications.Add(new ApplicationEntity { JobId = popular.Id, UserId = first.Id, Status = ApplicationStatus.New });
        await db.SaveChangesAsync(Ct);
        var repo = new EfAdminRepository(db);

        async Task<IEnumerable<string>> Users(AdminSort sort) =>
            (await repo.ListUsersAsync(new AdminUserQuery(Mark, null, null, 1, 20, sort), Ct)).Items.Select(u => u.FullName.Split(' ')[0]);
        async Task<IEnumerable<string>> Jobs(AdminSort sort) =>
            (await repo.ListJobsAsync(new AdminJobQuery(Mark, null, 1, 20, sort), Ct)).Items.Select(j => j.Title.Split(' ')[0]);

        Assert.Equal("Anh,Binh", string.Join(",", await Users(new("name", false))));
        Assert.Equal("Binh,Anh", string.Join(",", await Users(new("email", false))));
        Assert.Equal("Alpha,Beta", string.Join(",", await Jobs(new("title", false))));
        Assert.Equal("Beta,Alpha", string.Join(",", await Jobs(new("company", false))));
        Assert.Equal("Alpha,Beta", string.Join(",", await Jobs(new("applications", true))));
    }

    [Fact]
    public async Task Categories_messages_and_ratings_sort_and_search()
    {
        await using var db = Open();
        if (db is null) return;
        await using var tx = await db.Database.BeginTransactionAsync(Ct);
        db.Categories.AddRange(new CategoryEntity { Name = $"B {Mark}" }, new CategoryEntity { Name = $"A {Mark}" });
        db.ContactMessages.AddRange(
            new ContactMessageEntity { Name = "Binh", Email = "a@example.test", Message = Mark },
            new ContactMessageEntity { Name = "Anh", Email = "b@example.test", Message = Mark });
        db.SiteRatings.AddRange(new SiteRatingEntity { Rating = 5 }, new SiteRatingEntity { Rating = 1 });
        await db.SaveChangesAsync(Ct);
        var repo = new EfAdminRepository(db);

        var categories = await repo.ListCategoriesPageAsync(1, 20, Mark, new("name", false), Ct);
        Assert.Equal(2, categories.Total);
        Assert.Equal($"A {Mark}|B {Mark}", string.Join("|", categories.Items.Select(c => c.Name)));
        Assert.Equal(2, (await repo.ListCategoriesPageAsync(1, 20, Mark, new("jobs", true), Ct)).Total);

        var byName = await repo.ListContactMessagesAsync(Mark, 1, 20, new("name", false), Ct);
        Assert.Equal("Anh,Binh", string.Join(",", byName.Items.Select(m => m.Name)));
        var byEmail = await repo.ListContactMessagesAsync(Mark, 1, 20, new("email", false), Ct);
        Assert.Equal("Binh,Anh", string.Join(",", byEmail.Items.Select(m => m.Name)));

        var low = (await repo.ListRatingsAsync(null, 1, 100, new("rating", false), Ct)).Items.Select(r => r.Rating).ToList();
        Assert.Equal(low.Order(), low);
        var high = (await repo.ListRatingsAsync(null, 1, 100, new("rating", true), Ct)).Items.Select(r => r.Rating).ToList();
        Assert.Equal(high.OrderDescending(), high);
    }

    [Fact]
    public async Task A_contact_message_keeps_its_resolution_time_until_it_is_reopened()
    {
        await using var db = Open();
        if (db is null) return;
        await using var tx = await db.Database.BeginTransactionAsync(Ct);
        var message = new ContactMessageEntity { Name = "Anh", Email = "a@example.test", Message = Mark };
        db.ContactMessages.Add(message);
        await db.SaveChangesAsync(Ct);
        var repo = new EfAdminRepository(db);
        var first = new DateTime(2026, 12, 1, 8, 0, 0, DateTimeKind.Utc);
        async Task<ContactMessageRow> Row(string status) => Assert.Single((await repo.ListContactMessagesAsync(Mark, 1, 20, null, Ct, status)).Items);

        Assert.Equal(ContactStatus.Unhandled, await repo.SetContactMessageStatusAsync(message.Id, ContactStatus.Resolved, first, Ct));
        Assert.Equal(ContactStatus.Resolved, await repo.SetContactMessageStatusAsync(message.Id, ContactStatus.Resolved, first.AddHours(1), Ct));
        Assert.Equal(first, (await Row(ContactStatus.Resolved)).ResolvedAt);
        Assert.Equal(ContactStatus.Resolved, await repo.SetContactMessageStatusAsync(message.Id, ContactStatus.InProgress, first.AddHours(2), Ct));
        Assert.Null((await Row(ContactStatus.InProgress)).ResolvedAt);
        Assert.Null(await repo.SetContactMessageStatusAsync(int.MaxValue, ContactStatus.Resolved, first, Ct));
    }

    [Fact]
    public async Task The_audit_log_searches_the_target_and_the_administrator_and_sorts_by_action()
    {
        await using var db = Open();
        if (db is null) return;
        await using var tx = await db.Database.BeginTransactionAsync(Ct);
        var admin = Person("Quản trị", $"admin-{Mark}@example.test");
        admin.Role = UserRole.Admin;
        db.Users.Add(admin);
        await db.SaveChangesAsync(Ct);
        AdminAuditEntity Entry(string action, string label) => new()
        {
            AdminId = admin.Id, Action = action, TargetType = "job", TargetLabel = label, CreatedAt = DateTime.UtcNow,
        };
        db.AdminAudit.AddRange(Entry("user.delete", "one"), Entry("job.approve", "two 100%"));
        await db.SaveChangesAsync(Ct);
        var log = new EfAuditLog(db);

        var byAdmin = await log.ListAsync(new AuditQuery(null, 1, 20, Mark, new("action", false)), Ct);
        Assert.Equal("job.approve,user.delete", string.Join(",", byAdmin.Items.Select(a => a.Action)));
        // "%" is a character to look for, not a wildcard.
        var literal = await log.ListAsync(new AuditQuery(null, 1, 20, "100%"), Ct);
        Assert.Contains(literal.Items, a => a.TargetLabel == "two 100%");
        Assert.All(literal.Items, a => Assert.Contains("100%", $"{a.TargetLabel} {a.Details}"));
    }

    [Fact]
    public async Task Monthly_counts_put_a_late_utc_evening_into_the_next_vietnam_month()
    {
        await using var db = Open();
        if (db is null) return;
        await using var tx = await db.Database.BeginTransactionAsync(Ct);
        var repo = new EfAdminRepository(db);
        var since = new DateTime(2030, 1, 1);
        var job = Posting("Gamma", "Acme");
        var user = Person("Chi", $"c-{Mark}@example.test");
        db.Jobs.Add(job);
        db.Users.Add(user);
        await db.SaveChangesAsync(Ct);
        db.Applications.Add(new ApplicationEntity { JobId = job.Id, UserId = user.Id, Status = ApplicationStatus.New, AppliedAt = new DateTime(2030, 1, 31, 18, 0, 0) });
        await db.SaveChangesAsync(Ct);

        var row = Assert.Single(await repo.GetMonthlyCountsAsync(since, Ct));
        Assert.Equal(new MonthlyCount(ActivityKind.Applications, 2030, 2, 1), row);
    }
}
