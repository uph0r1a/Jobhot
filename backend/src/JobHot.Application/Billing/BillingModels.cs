namespace JobHot.Application.Billing;

/// <summary>One purchasable (or free) plan. Prices are whole VND. <c>Credits</c> are featured placements per 30-day period, each lasting <c>Days</c>.</summary>
public sealed record BillingPlan(string Name, long Price, int Credits, int Days);

public static class BillingCatalog
{
    public static readonly IReadOnlyList<BillingPlan> Plans =
    [
        new("Free", 0, 0, 0),
        new("Pro", 499_000, 3, 7),
        new("Business", 1_499_000, 12, 14),
    ];

    public static BillingPlan Free => Plans[0];

    /// <summary>A plan that can be bought (never the free one); null for an unknown name.</summary>
    public static BillingPlan? Paid(string? name) => Plans.FirstOrDefault(plan => plan.Price > 0 && plan.Name == name);

    /// <summary>The plan an order was bought for, falling back to the free plan for a name this code no longer knows.</summary>
    public static BillingPlan ByName(string? name) => Plans.FirstOrDefault(plan => plan.Name == name) ?? Free;

    public static bool ValidMonths(int months) => months is 1 or 12;

    /// <summary>The price of a prepaid term: 1 month at list price, 12 months at 20% off.</summary>
    public static long Quote(long price, int months) => months == 12 ? price * 12 * 8 / 10 : price * months;

    public static DateTime Expiry(DateTime now, int months) => now.AddDays(months * 30);
}

public sealed record BillingOrder(string Id, int UserId, string Plan, int Months, long Amount, string? SessionId, DateTime? PaidAt, DateTime? ExpiresAt, DateTime CreatedAt);

/// <summary>An active job of the employer that can be featured; <c>Until</c> is set while it already is.</summary>
public sealed record BillingJob(int Id, string Title, string Location, DateTime? Until);

public sealed record BillingReceipt(string Id, string Plan, long Amount, int Months, DateTime PaidAt, DateTime ExpiresAt);

public sealed record BillingAccount(string Name, string Company, IReadOnlyList<BillingJob> Jobs, IReadOnlyList<BillingReceipt> History, BillingOrder? Active, int Used);

public enum FeatureOutcome { Featured, NoPlan, NotYourJob, NoCredits, AlreadyFeatured, Busy }

public enum PaymentOutcome { Paid, AlreadyPaid, Mismatch }

/// <summary>What the payment provider says about one hosted checkout page. <c>Status</c> is "open", "complete" or "expired" (Stripe's words).</summary>
public sealed record CheckoutSession(string Id, string Status, string? Url);

public sealed record NewCheckout(string OrderId, string ProductName, long Amount);

/// <summary>The part of a paid-checkout event the service acts on.</summary>
public sealed record CheckoutPayment(string SessionId, string PaymentStatus, string Mode, long AmountTotal, string Currency, string? OrderId);
