using JobHot.Application.Billing;
using JobHot.Domain;
using JobHot.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Tests;

/// <summary>
/// FEAT-20 on a real MariaDB (patch 009): a payment counts once, a plan ends, only an employer has an account, one employer cannot touch another's job or
/// order, and a credit cannot be spent twice. Needs <c>JOBHOT_TEST_DB</c> (<c>scripts/reset-db.sh</c>). <c>FeatureAsync</c> runs its own transaction, so the
/// rows are committed and removed again afterwards.
/// </summary>
public sealed class BillingRepositoryTests
{
    private static readonly CancellationToken Ct = CancellationToken.None;

    [Fact]
    public async Task A_payment_is_applied_once_and_only_when_session_order_amount_and_currency_match()
    {
        await using var world = await World.CreateAsync();
        if (world is null) return;
        var now = DateTime.UtcNow;
        var order = await world.OrderAsync(world.FirstEmployer, now);
        var paid = World.Payment(order);

        await using var db = world.Open();
        var repository = new EfBillingRepository(db);

        Assert.Equal(PaymentOutcome.Mismatch, await repository.MarkPaidAsync(paid with { AmountTotal = 1 }, now, Ct));
        Assert.Equal(PaymentOutcome.Mismatch, await repository.MarkPaidAsync(paid with { Currency = "usd" }, now, Ct));
        Assert.Equal(PaymentOutcome.Mismatch, await repository.MarkPaidAsync(paid with { OrderId = "another-order" }, now, Ct));
        Assert.Null(await repository.FindActiveOrderAsync(world.FirstEmployer, now, Ct));

        Assert.Equal(PaymentOutcome.Paid, await repository.MarkPaidAsync(paid, now, Ct));
        var expires = (await repository.FindActiveOrderAsync(world.FirstEmployer, now, Ct))!.ExpiresAt;

        // The provider delivers the same event again, ten days later: no second term, no later expiry.
        Assert.Equal(PaymentOutcome.AlreadyPaid, await repository.MarkPaidAsync(paid, now.AddDays(10), Ct));
        Assert.Equal(expires, (await repository.FindActiveOrderAsync(world.FirstEmployer, now, Ct))!.ExpiresAt);
    }

    [Fact]
    public async Task After_the_plan_ends_there_is_no_active_order_no_placement_and_no_new_one()
    {
        await using var world = await World.CreateAsync();
        if (world is null) return;
        var now = DateTime.UtcNow;
        var order = await world.OrderAsync(world.FirstEmployer, now);

        await using var db = world.Open();
        var repository = new EfBillingRepository(db);
        await repository.MarkPaidAsync(World.Payment(order), now, Ct);
        // Bought one month, featured on its second-to-last day: the placement may not outlive the plan.
        var late = now.AddDays(29);
        Assert.Equal(FeatureOutcome.Featured, await repository.FeatureAsync(world.FirstEmployer, world.FirstJob, late, Ct));
        Assert.Contains(world.FirstJob, await repository.ListFeaturedJobIdsAsync(late, Ct));

        var after = now.AddDays(30).AddMinutes(1);
        Assert.Null(await repository.FindActiveOrderAsync(world.FirstEmployer, after, Ct));
        Assert.DoesNotContain(world.FirstJob, await repository.ListFeaturedJobIdsAsync(after, Ct));
        Assert.Equal(FeatureOutcome.NoPlan, await repository.FeatureAsync(world.FirstEmployer, world.FirstJob, after, Ct));
    }

    [Fact]
    public async Task A_seeker_has_no_billing_account_and_a_second_employer_cannot_use_or_see_the_first_ones_plan_or_jobs()
    {
        await using var world = await World.CreateAsync();
        if (world is null) return;
        var now = DateTime.UtcNow;
        var order = await world.OrderAsync(world.FirstEmployer, now);
        var other = await world.OrderAsync(world.SecondEmployer, now);

        await using var db = world.Open();
        var repository = new EfBillingRepository(db);
        await repository.MarkPaidAsync(World.Payment(order), now, Ct);

        Assert.Null(await repository.GetAccountAsync(world.Seeker, now, Ct));
        Assert.Equal(FeatureOutcome.NoPlan, await repository.FeatureAsync(world.Seeker, world.FirstJob, now, Ct));

        // The first employer's payment cannot be claimed for the second one's order.
        Assert.Equal(PaymentOutcome.Mismatch, await repository.MarkPaidAsync(World.Payment(other) with { OrderId = order.Id }, now, Ct));

        var second = await repository.GetAccountAsync(world.SecondEmployer, now, Ct);
        Assert.NotNull(second);
        Assert.Null(second.Active);
        Assert.Empty(second.History);
        Assert.DoesNotContain(second.Jobs, job => job.Id == world.FirstJob);
        Assert.Equal(FeatureOutcome.NoPlan, await repository.FeatureAsync(world.SecondEmployer, world.FirstJob, now, Ct));

        // Even with a plan of their own, the other company's job stays out of reach.
        await repository.MarkPaidAsync(World.Payment(other), now, Ct);
        Assert.Equal(FeatureOutcome.NotYourJob, await repository.FeatureAsync(world.SecondEmployer, world.FirstJob, now, Ct));
        Assert.DoesNotContain(world.FirstJob, await repository.ListFeaturedJobIdsAsync(now, Ct));
    }

    [Fact]
    public async Task The_last_credit_cannot_be_spent_twice_by_simultaneous_requests()
    {
        await using var world = await World.CreateAsync();
        if (world is null) return;
        var now = DateTime.UtcNow;
        var order = await world.OrderAsync(world.FirstEmployer, now);
        await using (var db = world.Open())
        {
            var repository = new EfBillingRepository(db);
            await repository.MarkPaidAsync(World.Payment(order), now, Ct);
            // Pro, one month: three credits. Spend two.
            foreach (var job in world.ExtraJobs.Take(2)) Assert.Equal(FeatureOutcome.Featured, await repository.FeatureAsync(world.FirstEmployer, job, now, Ct));
        }

        async Task<FeatureOutcome> Spend(int job)
        {
            await using var db = world.Open();
            return await new EfBillingRepository(db).FeatureAsync(world.FirstEmployer, job, now, Ct);
        }

        var outcomes = await Task.WhenAll(Spend(world.FirstJob), Spend(world.ExtraJobs[2]));

        Assert.Single(outcomes, outcome => outcome == FeatureOutcome.Featured);
        await using var check = world.Open();
        Assert.Equal(3, await check.BillingFeatures.CountAsync(f => f.OrderId == order.Id, Ct));
    }

    private sealed class World : IAsyncDisposable
    {
        private readonly string _connection;
        private readonly List<int> _users = [];
        private readonly List<int> _jobs = [];

        private World(string connection) => _connection = connection;

        public int FirstEmployer { get; private set; }
        public int SecondEmployer { get; private set; }
        public int Seeker { get; private set; }
        public int FirstJob { get; private set; }
        public List<int> ExtraJobs { get; } = [];

        public JobHotDbContext Open() =>
            new(new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(_connection, ServerVersion.AutoDetect(_connection), mysql => mysql.EnableRetryOnFailure(maxRetryCount: 3)).Options); // as production

        public static async Task<World?> CreateAsync()
        {
            var connection = Environment.GetEnvironmentVariable("JOBHOT_TEST_DB");
            if (string.IsNullOrWhiteSpace(connection))
            {
                // CI sets this so that a missing database fails the run instead of passing by doing nothing (NEW-197).
                if (Environment.GetEnvironmentVariable("JOBHOT_REQUIRE_TEST_DB") is "1" or "true") throw new InvalidOperationException("JOBHOT_TEST_DB is required.");
                return null;
            }

            var world = new World(connection);
            await using var db = world.Open();
            var token = Guid.NewGuid().ToString("N")[..10];

            async Task<UserEntity> User(string who, UserRole role)
            {
                var user = new UserEntity { FullName = who, Email = $"billing-{token}-{who}@example.com", PasswordHash = "x", Role = role, Status = UserStatus.Active };
                db.Users.Add(user);
                await db.SaveChangesAsync(Ct);
                world._users.Add(user.Id);
                return user;
            }

            async Task<int> Company(int userId)
            {
                var employer = new EmployerEntity { UserId = userId, Name = "Billing test " + token, CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow };
                db.Employers.Add(employer);
                await db.SaveChangesAsync(Ct);
                return employer.Id;
            }

            async Task<int> Job(int companyId)
            {
                var job = new JobEntity { CompanyId = companyId, Title = "Billing " + token, Company = "Billing test", Location = "Hà Nội", WorkType = "Full-time", Level = "Junior", Status = JobStatus.Active };
                db.Jobs.Add(job);
                await db.SaveChangesAsync(Ct);
                world._jobs.Add(job.Id);
                return job.Id;
            }

            world.FirstEmployer = (await User("first", UserRole.Employer)).Id;
            world.SecondEmployer = (await User("second", UserRole.Employer)).Id;
            world.Seeker = (await User("seeker", UserRole.User)).Id;
            var first = await Company(world.FirstEmployer);
            await Company(world.SecondEmployer);
            world.FirstJob = await Job(first);
            for (var i = 0; i < 3; i++) world.ExtraJobs.Add(await Job(first));
            return world;
        }

        public async Task<BillingOrder> OrderAsync(int userId, DateTime now)
        {
            await using var db = Open();
            var repository = new EfBillingRepository(db);
            var id = Guid.NewGuid().ToString();
            var order = new BillingOrder(id, userId, "Pro", 1, 499_000, "cs_test_" + id, null, null, now);
            await repository.CreateOrderAsync(order, Ct);
            await repository.AttachSessionAsync(id, order.SessionId!, Ct);
            return order;
        }

        public static CheckoutPayment Payment(BillingOrder order) => new(order.SessionId!, "paid", "payment", order.Amount, "vnd", order.Id);

        public async ValueTask DisposeAsync()
        {
            await using var db = Open();
            // Orders and placements go with their user and job (ON DELETE CASCADE); companies go with their user.
            await db.Jobs.Where(j => _jobs.Contains(j.Id)).ExecuteDeleteAsync(Ct);
            await db.Users.Where(u => _users.Contains(u.Id)).ExecuteDeleteAsync(Ct);
        }
    }
}
