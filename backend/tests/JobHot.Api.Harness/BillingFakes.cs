using JobHot.Application.Billing;

namespace JobHot.Harness;

// Without Billing__WebhookSecret this behaves like a deployment with billing off (what e2e.py expects). With it (billing_e2e.py) the provider is a fake
// that hands out checkout pages, and the webhook signature is checked by the real StripeWebhook over the raw request body.
public sealed class FakeGateway(IConfiguration configuration) : IPaymentGateway
{
    private string? Secret => configuration["Billing:WebhookSecret"];
    public bool Enabled => !string.IsNullOrEmpty(Secret);
    public Task<CheckoutSession> CreateCheckoutAsync(NewCheckout checkout, CancellationToken ct) =>
        Enabled ? Task.FromResult(new CheckoutSession("cs_" + checkout.OrderId, "open", "https://checkout.example/" + checkout.OrderId)) : throw new InvalidOperationException("billing is off");
    public Task<CheckoutSession?> GetCheckoutAsync(string sessionId, CancellationToken ct) => Task.FromResult<CheckoutSession?>(null);
    public Task ExpireCheckoutAsync(string sessionId, CancellationToken ct) => Task.CompletedTask;
    public bool VerifyWebhook(string payload, string? signatureHeader, DateTimeOffset now) => Enabled && StripeWebhook.Verify(payload, signatureHeader, Secret!, now);
}

// Only enough to drive the HTTP layer. Pay-once, expiry and ownership are tested on the real repository (BillingRepositoryTests).
public sealed class FakeBilling : IBillingRepository
{
    public Task<BillingAccount?> GetAccountAsync(int userId, DateTime now, CancellationToken ct) => Task.FromResult<BillingAccount?>(new BillingAccount("Employer", "Company", [], [], null, 0));
    public Task<BillingOrder?> FindActiveOrderAsync(int userId, DateTime now, CancellationToken ct) => Task.FromResult<BillingOrder?>(null);
    public Task<BillingOrder?> FindPendingOrderAsync(int userId, DateTime now, CancellationToken ct) => Task.FromResult<BillingOrder?>(null);
    public Task CreateOrderAsync(BillingOrder order, CancellationToken ct) => Task.CompletedTask;
    public Task AttachSessionAsync(string orderId, string sessionId, CancellationToken ct) => Task.CompletedTask;
    public Task<PaymentOutcome> MarkPaidAsync(CheckoutPayment payment, DateTime now, CancellationToken ct) =>
        Task.FromResult(payment.SessionId == "cs_" + payment.OrderId ? PaymentOutcome.Paid : PaymentOutcome.Mismatch);
    public Task<FeatureOutcome> FeatureAsync(int userId, int jobId, DateTime now, CancellationToken ct) => Task.FromResult(FeatureOutcome.NoPlan);
    public Task<IReadOnlyList<int>> ListFeaturedJobIdsAsync(DateTime now, CancellationToken ct) => Task.FromResult<IReadOnlyList<int>>([]);
}
