namespace JobHot.Application.Billing;

public interface IBillingRepository
{
    /// <summary>The employer's name, company, featurable jobs, receipts and current plan; null when the account is not an employer.</summary>
    Task<BillingAccount?> GetAccountAsync(int userId, DateTime now, CancellationToken ct);

    Task<BillingOrder?> FindActiveOrderAsync(int userId, DateTime now, CancellationToken ct);

    /// <summary>The newest unpaid order of this user that already has a checkout page and is under a day old.</summary>
    Task<BillingOrder?> FindPendingOrderAsync(int userId, DateTime now, CancellationToken ct);

    Task CreateOrderAsync(BillingOrder order, CancellationToken ct);

    Task AttachSessionAsync(string orderId, string sessionId, CancellationToken ct);

    /// <summary>
    /// Marks the order of this checkout session paid, exactly once: a replayed event answers <see cref="PaymentOutcome.AlreadyPaid"/> and changes nothing.
    /// <see cref="PaymentOutcome.Mismatch"/> when the session, order id, amount or currency do not belong together.
    /// </summary>
    Task<PaymentOutcome> MarkPaidAsync(CheckoutPayment payment, DateTime now, CancellationToken ct);

    /// <summary>Spends one credit of the user's active plan on one of the user's active jobs, atomically.</summary>
    Task<FeatureOutcome> FeatureAsync(int userId, int jobId, DateTime now, CancellationToken ct);

    /// <summary>Ids of public jobs that are featured right now (the plan has not ended and neither has the placement).</summary>
    Task<IReadOnlyList<int>> ListFeaturedJobIdsAsync(DateTime now, CancellationToken ct);
}

/// <summary>The card-payment provider (Stripe). Disabled until its keys are configured: then no purchase starts and nothing is simulated.</summary>
public interface IPaymentGateway
{
    bool Enabled { get; }

    Task<CheckoutSession> CreateCheckoutAsync(NewCheckout checkout, CancellationToken ct);

    Task<CheckoutSession?> GetCheckoutAsync(string sessionId, CancellationToken ct);

    Task ExpireCheckoutAsync(string sessionId, CancellationToken ct);

    /// <summary>True when the signature header proves the payload came from the provider, unmodified and recently.</summary>
    bool VerifyWebhook(string payload, string? signatureHeader, DateTimeOffset now);
}
