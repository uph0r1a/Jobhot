using JobHot.Domain;
using JobHot.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Tests;

/// <summary>
/// MIG-03a acceptance on a real MariaDB: the EF mappings of the redesigned schema (patch 004) read and write what the database holds. Salary,
/// status and category data come back through the production repositories, and the constraints the patch added still bite. Both tests need the
/// scratch database from <c>scripts/reset-db.sh</c> (seed + patches) in <c>JOBHOT_TEST_DB</c> and return early when it is unset, like
/// <see cref="MessageTests"/>. The second one rolls everything back.
/// </summary>
public sealed class RedesignedMappingsTests
{
    private static JobHotDbContext? Open()
    {
        var connection = Environment.GetEnvironmentVariable("JOBHOT_TEST_DB");
        if (string.IsNullOrWhiteSpace(connection)) return null;
        var options = new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(connection, ServerVersion.AutoDetect(connection)).Options;
        return new JobHotDbContext(options);
    }

    [Fact]
    public async Task Seeded_jobs_and_categories_come_back_with_the_backfilled_salary_status_and_merged_categories()
    {
        await using var db = Open();
        if (db is null) return;
        var ct = CancellationToken.None;
        var jobs = new EfJobRepository(db, TimeProvider.System);

        // Job 5: "20-35 triệu" in the seed, backfilled by patch 004 into structured VND amounts; it belongs to company 1 (user 4) and category 1.
        var job = await jobs.FindActiveAsync(5, ct);
        Assert.NotNull(job);
        Assert.Equal(JobStatus.Active, job.Status);
        Assert.Equal("20-35 triệu", job.Salary);
        Assert.Equal(20_000_000, job.SalaryMin);
        Assert.Equal(35_000_000, job.SalaryMax);
        Assert.Equal("VND", job.SalaryCurrency);
        Assert.False(job.SalaryNegotiable);
        Assert.Equal(4, job.EmployerId);
        Assert.Equal("Công nghệ thông tin", job.CategoryName);
        Assert.Equal("code", job.CategoryIcon); // patch 008 (UI-04) turned the emoji into the icon key

        // Job 9 is closed: its status maps, and the public lookup does not return it.
        Assert.Null(await jobs.FindActiveAsync(9, ct));
        Assert.Equal(JobStatus.Closed, await db.Jobs.AsNoTracking().Where(j => j.Id == 9).Select(j => j.Status).SingleAsync(ct));

        // The English duplicates were merged into the Vietnamese rows (patch 004 step 2); Government has no twin and stays.
        var categories = await new EfCategoryRepository(db).ListWithActiveCountsAsync(ct);
        Assert.Equal(12, categories.Count);
        Assert.DoesNotContain(categories, c => c.Name is "IT & Software" or "Marketing" or "Finance" or "Healthcare");
        Assert.Contains(categories, c => c.Name == "Government");
        Assert.Equal(3, categories.Single(c => c.Name == "Công nghệ thông tin").Count); // jobs 5, 7 and 10, moved over by the merge
        Assert.Equal(2, categories.Single(c => c.Name == "Marketing / PR").Count);
        Assert.Equal(0, categories.Single(c => c.Name == "Thiết kế").Count); // its only job is closed
    }

    [Fact]
    public async Task Salary_status_category_and_application_values_round_trip_and_the_new_constraints_hold()
    {
        await using var db = Open();
        if (db is null) return;
        var ct = CancellationToken.None;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var jobs = new EfJobRepository(db, TimeProvider.System);
        var categories = new EfCategoryRepository(db);

        var category = new CategoryEntity { Name = "Mapping test category", Icon = "🧪" };
        db.Categories.Add(category);
        await db.SaveChangesAsync(ct);

        JobEntity NewJob(string title) => new()
        {
            Title = title, Company = "Mapping Co", Location = "Hà Nội", WorkType = "Full-time", Level = "Senior",
            CompanyId = 1, CategoryId = category.Id,
        };

        // A USD range, written as pending (what a posting without a status gets, NEW-44).
        var usd = NewJob("Kỹ sư thử nghiệm 🧪");
        usd.Salary = "$1,000 - $2,000";
        usd.SalaryMin = 1000;
        usd.SalaryMax = 2000;
        usd.SalaryCurrency = "USD";
        var negotiable = NewJob("Vị trí thương lượng");
        negotiable.Salary = "Thoả thuận";
        negotiable.SalaryNegotiable = true;
        db.Jobs.AddRange(usd, negotiable);
        await db.SaveChangesAsync(ct);
        var (usdId, negotiableId) = (usd.Id, negotiable.Id);
        db.ChangeTracker.Clear();

        // Pending is not public, whatever its salary says.
        Assert.Null(await jobs.FindActiveAsync(usdId, ct));
        Assert.Equal(0, (await categories.ListWithActiveCountsAsync(ct)).Single(c => c.Id == category.Id).Count);

        foreach (var entity in await db.Jobs.Where(j => j.Id == usdId || j.Id == negotiableId).ToListAsync(ct)) entity.Status = JobStatus.Active;
        await db.SaveChangesAsync(ct);
        db.ChangeTracker.Clear();

        var fromUsd = await jobs.FindActiveAsync(usdId, ct);
        Assert.NotNull(fromUsd);
        Assert.Equal(JobStatus.Active, fromUsd.Status);
        Assert.Equal("Kỹ sư thử nghiệm 🧪", fromUsd.Title);
        Assert.Equal("$1,000 - $2,000", fromUsd.Salary);
        Assert.Equal(1000, fromUsd.SalaryMin);
        Assert.Equal(2000, fromUsd.SalaryMax);
        Assert.Equal("USD", fromUsd.SalaryCurrency);
        Assert.False(fromUsd.SalaryNegotiable);
        Assert.Equal(4, fromUsd.EmployerId); // company 1 belongs to user 4
        Assert.Equal("Mapping test category", fromUsd.CategoryName);
        Assert.Equal("🧪", fromUsd.CategoryIcon);

        var fromNegotiable = await jobs.FindActiveAsync(negotiableId, ct);
        Assert.NotNull(fromNegotiable);
        Assert.True(fromNegotiable.SalaryNegotiable);
        Assert.Null(fromNegotiable.SalaryMin);
        Assert.Null(fromNegotiable.SalaryMax);
        Assert.Equal("VND", fromNegotiable.SalaryCurrency); // the column default

        Assert.Equal(2, (await categories.ListWithActiveCountsAsync(ct)).Single(c => c.Id == category.Id).Count);

        // Every application status the patch allows survives a write and a fresh read (the CHECK-constrained VARCHAR, not an ENUM).
        Assert.True(await new EfApplicationRepository(db).TryCreateAsync(7, usdId, ct));
        db.ChangeTracker.Clear();
        var applicationId = await db.Applications.Where(a => a.UserId == 7 && a.JobId == usdId).Select(a => a.Id).SingleAsync(ct);
        foreach (var status in Enum.GetValues<ApplicationStatus>())
        {
            var application = await db.Applications.SingleAsync(a => a.Id == applicationId, ct);
            application.Status = status;
            await db.SaveChangesAsync(ct);
            db.ChangeTracker.Clear();
            Assert.Equal(status, await db.Applications.AsNoTracking().Where(a => a.Id == applicationId).Select(a => a.Status).SingleAsync(ct));
        }

        var applied = (await new EfApplicationRepository(db).ListForUserAsync(7, ct)).Single(a => a.JobId == usdId);
        Assert.Equal(ApplicationStatus.Withdrawn, applied.Status); // the last one written above
        Assert.Equal("$1,000 - $2,000", applied.Salary);

        // A soft-deleted posting leaves the public lookup and the category count (patch 004: deleted_at).
        var toDelete = await db.Jobs.SingleAsync(j => j.Id == usdId, ct);
        toDelete.DeletedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        db.ChangeTracker.Clear();
        Assert.Null(await jobs.FindActiveAsync(usdId, ct));
        Assert.Equal(1, (await categories.ListWithActiveCountsAsync(ct)).Single(c => c.Id == category.Id).Count);

        // The CHECK constraints of patch 004 are enforced by the database: a reversed range and an unknown currency are refused.
        var reversed = NewJob("Reversed range");
        reversed.SalaryMin = 2000;
        reversed.SalaryMax = 1000;
        db.Jobs.Add(reversed);
        await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(ct));
        db.ChangeTracker.Clear();

        var euro = NewJob("Unknown currency");
        euro.SalaryCurrency = "EUR";
        db.Jobs.Add(euro);
        await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(ct));
        db.ChangeTracker.Clear();

        await tx.RollbackAsync(ct);
    }

    [Fact]
    public async Task Company_statistics_count_only_companies_with_an_open_posting()
    {
        await using var db = Open();
        if (db is null) return;
        var ct = CancellationToken.None;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var jobs = new EfJobRepository(db, TimeProvider.System);
        var before = (await jobs.GetStatsAsync(ct)).Companies;

        JobEntity Posting(string company, JobStatus status) => new()
        {
            Title = "Stats test", Company = company, Location = "Hà Nội", WorkType = "Full-time", Level = "Senior",
            CompanyId = 1, CategoryId = 1, Status = status,
        };
        db.Jobs.Add(Posting("Stats Closed Co", JobStatus.Closed));
        await db.SaveChangesAsync(ct);
        Assert.Equal(before, (await jobs.GetStatsAsync(ct)).Companies);

        db.Jobs.Add(Posting("Stats Open Co", JobStatus.Active));
        await db.SaveChangesAsync(ct);
        Assert.Equal(before + 1, (await jobs.GetStatsAsync(ct)).Companies);
    }
}
