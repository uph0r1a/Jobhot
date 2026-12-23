namespace JobHot.Infrastructure.Persistence;

// backend/db/009_billing.sql. Times are UTC.

internal sealed class BillingOrderEntity
{
    public string Id { get; set; } = "";
    public int UserId { get; set; }
    public string Plan { get; set; } = "";
    public int Months { get; set; }
    public long Amount { get; set; }
    public string? SessionId { get; set; }
    public DateTime? PaidAt { get; set; }
    public DateTime? ExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

internal sealed class BillingFeatureEntity
{
    public int Id { get; set; }
    public string OrderId { get; set; } = "";
    /// <summary>1, 2, 3 ... within one order; UNIQUE (order_id, seq) is the guard against spending one credit twice.</summary>
    public int Seq { get; set; }
    public int JobId { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; }
}
