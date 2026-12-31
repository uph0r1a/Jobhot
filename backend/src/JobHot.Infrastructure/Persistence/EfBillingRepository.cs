using System.Data;
using System.Linq.Expressions;
using JobHot.Application.Billing;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfBillingRepository(JobHotDbContext db) : IBillingRepository
{
    // MariaDB hands back DATETIME with Kind Unspecified; every value in it is UTC, and saying so makes the JSON carry the "Z".
    private static DateTime Utc(DateTime value) => DateTime.SpecifyKind(value, DateTimeKind.Utc);

    private static DateTime? Utc(DateTime? value) => value is { } v ? Utc(v) : null;

    // An expression, so EF selects exactly these columns (API-06); Utc() runs on the client, on the selected values.
    private static readonly Expression<Func<BillingOrderEntity, BillingOrder>> ToOrder = o =>
        new BillingOrder(o.Id, o.UserId, o.Plan, o.Months, o.Amount, o.SessionId, Utc(o.PaidAt), Utc(o.ExpiresAt), Utc(o.CreatedAt));

    // A listing's closing date is a calendar date in Vietnam (UTC+7), the same rule the public job search uses.
    private static DateOnly Today(DateTime now) => JobCalendar.DateOf(now);

    private IQueryable<JobEntity> FeaturableJobs(int userId, DateTime now)
    {
        var today = Today(now);
        return db.Jobs.AsNoTracking().Where(j => j.Employer != null && j.Employer.UserId == userId && j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today));
    }

    public async Task<BillingAccount?> GetAccountAsync(int userId, DateTime now, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId && u.Role == UserRole.Employer && u.Status == UserStatus.Active && u.DeletedAt == null)
            .Select(u => new { u.FullName })
            .SingleOrDefaultAsync(ct);
        if (user is null) return null;

        var companyName = await db.Employers.AsNoTracking().Where(e => e.UserId == userId).Select(e => e.Name).FirstOrDefaultAsync(ct);

        var paid = await db.BillingOrders.AsNoTracking().Where(o => o.UserId == userId && o.PaidAt != null).OrderByDescending(o => o.PaidAt).Select(ToOrder).ToListAsync(ct);
        var history = paid.Select(o => new BillingReceipt(o.Id, o.Plan, o.Amount, o.Months, o.PaidAt!.Value, o.ExpiresAt ?? o.PaidAt.Value)).ToList();
        var active = paid.FirstOrDefault(o => o.ExpiresAt > now);

        var placements = active is null
            ? []
            : await db.BillingFeatures.AsNoTracking().Where(f => f.OrderId == active.Id).Select(f => new { f.JobId, f.ExpiresAt }).ToListAsync(ct);

        var jobs = (await FeaturableJobs(userId, now).OrderBy(j => j.Id).Select(j => new { j.Id, j.Title, j.Location }).ToListAsync(ct))
            .Select(j => new BillingJob(j.Id, j.Title, j.Location, placements.Where(f => f.JobId == j.Id && f.ExpiresAt > now).Select(f => (DateTime?)Utc(f.ExpiresAt)).Max()))
            .OrderByDescending(j => j.Until.HasValue)
            .ToList();

        return new BillingAccount(user.FullName, companyName ?? "", jobs, history, active, placements.Count);
    }

    public Task<BillingOrder?> FindActiveOrderAsync(int userId, DateTime now, CancellationToken ct) =>
        db.BillingOrders.AsNoTracking().Where(o => o.UserId == userId && o.PaidAt != null && o.ExpiresAt > now).OrderByDescending(o => o.PaidAt).Select(ToOrder).FirstOrDefaultAsync(ct);

    public Task<BillingOrder?> FindPendingOrderAsync(int userId, DateTime now, CancellationToken ct)
    {
        var since = now.AddDays(-1);
        return db.BillingOrders.AsNoTracking()
            .Where(o => o.UserId == userId && o.PaidAt == null && o.SessionId != null && o.CreatedAt > since)
            .OrderByDescending(o => o.CreatedAt).Select(ToOrder).FirstOrDefaultAsync(ct);
    }

    public async Task CreateOrderAsync(BillingOrder order, CancellationToken ct)
    {
        db.BillingOrders.Add(new BillingOrderEntity { Id = order.Id, UserId = order.UserId, Plan = order.Plan, Months = order.Months, Amount = order.Amount, CreatedAt = order.CreatedAt });
        await db.SaveChangesAsync(ct);
    }

    public Task AttachSessionAsync(string orderId, string sessionId, CancellationToken ct) =>
        db.BillingOrders.Where(o => o.Id == orderId && o.SessionId == null).ExecuteUpdateAsync(s => s.SetProperty(o => o.SessionId, sessionId), ct);

    public async Task<PaymentOutcome> MarkPaidAsync(CheckoutPayment payment, DateTime now, CancellationToken ct)
    {
        var order = await db.BillingOrders.AsNoTracking().Where(o => o.SessionId == payment.SessionId).Select(o => new { o.Id, o.Amount, o.Months }).SingleOrDefaultAsync(ct);
        if (order is null || payment.OrderId != order.Id || order.Amount != payment.AmountTotal || !string.Equals(payment.Currency, "vnd", StringComparison.OrdinalIgnoreCase)) return PaymentOutcome.Mismatch;

        var expires = BillingCatalog.Expiry(now, order.Months);
        var changed = await db.BillingOrders.Where(o => o.Id == order.Id && o.PaidAt == null).ExecuteUpdateAsync(s => s.SetProperty(o => o.PaidAt, now).SetProperty(o => o.ExpiresAt, expires), ct);
        return changed == 1 ? PaymentOutcome.Paid : PaymentOutcome.AlreadyPaid;
    }

    public async Task<FeatureOutcome> FeatureAsync(int userId, int jobId, DateTime now, CancellationToken ct)
    {
        try
        {
            // A serializable transaction inside the retry strategy (the strategy re-runs the whole block on a deadlock). The unique (order_id, seq) key is the last line of defence.
            return await db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
            {
                db.ChangeTracker.Clear();
                await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);

                var order = await db.BillingOrders.Where(o => o.UserId == userId && o.PaidAt != null && o.ExpiresAt > now).OrderByDescending(o => o.PaidAt)
                    .Select(o => new { o.Id, o.Plan, o.Months, o.ExpiresAt }).FirstOrDefaultAsync(ct);
                if (order is null) return FeatureOutcome.NoPlan;
                if (!await FeaturableJobs(userId, now).AnyAsync(j => j.Id == jobId, ct)) return FeatureOutcome.NotYourJob;

                var plan = BillingCatalog.ByName(order.Plan);
                var placements = await db.BillingFeatures.Where(f => f.OrderId == order.Id).Select(f => new { f.JobId, f.ExpiresAt }).ToListAsync(ct);
                if (placements.Count >= plan.Credits * order.Months) return FeatureOutcome.NoCredits;
                if (placements.Any(f => f.JobId == jobId && f.ExpiresAt > now)) return FeatureOutcome.AlreadyFeatured;

                var ends = now.AddDays(plan.Days);
                var planEnds = order.ExpiresAt!.Value;
                db.BillingFeatures.Add(new BillingFeatureEntity { OrderId = order.Id, Seq = placements.Count + 1, JobId = jobId, ExpiresAt = ends < planEnds ? ends : planEnds, CreatedAt = now });
                await db.SaveChangesAsync(ct);
                await transaction.CommitAsync(ct);
                return FeatureOutcome.Featured;
            });
        }
        catch (Exception exception) when (exception is DbUpdateException or RetryLimitExceededException)
        {
            db.ChangeTracker.Clear();
            return FeatureOutcome.Busy;
        }
    }

    public async Task<IReadOnlyList<int>> ListFeaturedJobIdsAsync(DateTime now, CancellationToken ct) =>
        await db.BillingFeatures.AsNoTracking()
            .Where(f => f.ExpiresAt > now
                && db.BillingOrders.Any(o => o.Id == f.OrderId && o.ExpiresAt > now)
                && db.Jobs.Any(j => j.Id == f.JobId && j.Status == JobStatus.Active && j.DeletedAt == null))
            .Select(f => f.JobId).Distinct().ToListAsync(ct);
}
