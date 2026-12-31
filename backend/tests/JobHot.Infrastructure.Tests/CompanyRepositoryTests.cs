using JobHot.Application.Companies;
using JobHot.Domain;
using JobHot.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Tests;

/// <summary>
/// NEW-148 / NEW-185 on a real MariaDB: two employers with one name stay two companies, and following is scoped to the follower. Rows are inserted inside a
/// transaction that is never committed. Needs the scratch database from <c>scripts/reset-db.sh</c> in <c>JOBHOT_TEST_DB</c> and returns early when it is unset.
/// </summary>
public sealed class CompanyRepositoryTests
{
    private const string Name = "Trùng Tên new185";
    private static readonly CancellationToken Ct = CancellationToken.None;

    private static JobHotDbContext? Open()
    {
        var connection = Environment.GetEnvironmentVariable("JOBHOT_TEST_DB");
        if (string.IsNullOrWhiteSpace(connection)) return null;
        var options = new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(connection, ServerVersion.AutoDetect(connection)).Options;
        return new JobHotDbContext(options);
    }

    private static UserEntity Person(string email, UserRole role) => new()
    {
        FullName = "new185", Email = email, PasswordHash = "x", Role = role, Status = UserStatus.Active,
    };

    [Fact]
    public async Task Same_name_companies_stay_apart_and_follows_belong_to_the_follower()
    {
        await using var db = Open();
        if (db is null) return;
        await using var tx = await db.Database.BeginTransactionAsync(Ct);
        var owners = new[] { Person("a-new185@example.test", UserRole.Employer), Person("b-new185@example.test", UserRole.Employer) };
        var seeker = Person("s-new185@example.test", UserRole.User);
        var other = Person("o-new185@example.test", UserRole.User);
        db.Users.AddRange(owners[0], owners[1], seeker, other);
        await db.SaveChangesAsync(Ct);
        var employers = owners.Select(o => new EmployerEntity { UserId = o.Id, Name = Name }).ToList();
        db.Employers.AddRange(employers);
        await db.SaveChangesAsync(Ct);
        db.Jobs.AddRange(employers.Select(e => new JobEntity
        {
            Title = "new185", Company = Name, CompanyId = e.Id, CategoryId = 1, Location = "Hà Nội", WorkType = "Full-time", Level = "Senior", Status = JobStatus.Active,
        }));
        await db.SaveChangesAsync(Ct);
        var repo = new EfCompanyRepository(db, TimeProvider.System);

        var found = await repo.ListAsync(Name, 1, 20, Ct);
        Assert.Equal(2, found.Total);
        Assert.Equal(2, found.Items.Select(c => c.Id).Distinct().Count());
        Assert.Equal(1, (await repo.ListOpenJobsAsync(employers[0].Id, 1, 20, Ct)).Total);

        Assert.Equal(FollowOutcome.Done, await repo.FollowAsync(seeker.Id, employers[0].Id, 100, Ct));
        Assert.Equal(FollowOutcome.Done, await repo.FollowAsync(seeker.Id, employers[0].Id, 100, Ct));
        Assert.Equal(FollowOutcome.LimitReached, await repo.FollowAsync(seeker.Id, employers[1].Id, 1, Ct));
        Assert.Equal(employers[0].Id, Assert.Single(await repo.ListFollowedAsync(seeker.Id, Ct)).Id);
        Assert.Empty(await repo.ListFollowedAsync(other.Id, Ct));
        Assert.Equal(1, (await repo.ListFollowedJobsAsync(seeker.Id, 1, 20, Ct)).Total);

        await repo.UnfollowAsync(seeker.Id, employers[0].Id, Ct);
        Assert.Empty(await repo.ListFollowedAsync(seeker.Id, Ct));
    }
}
