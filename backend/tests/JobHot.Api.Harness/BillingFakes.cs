using JobHot.Application.Billing;

namespace JobHot.Harness;

// Billing without a payment provider, which is how a deployment without Billing__* settings behaves. Orders are never paid here.
public sealed class FakeGateway : IPaymentGateway
{
    public bool Enabled => false;
    public Task<CheckoutSession> CreateCheckoutAsync(NewCheckout checkout, CancellationToken ct) => throw new InvalidOperationException("billing is off");
    public Task<CheckoutSession?> GetCheckoutAsync(string sessionId, CancellationToken ct) => Task.FromResult<CheckoutSession?>(null);
    public Task ExpireCheckoutAsync(string sessionId, CancellationToken ct) => Task.CompletedTask;
    public bool VerifyWebhook(string payload, string? signatureHeader, DateTimeOffset now) => false;
}

public sealed class FakeBilling : IBillingRepository
{
    public Task<BillingAccount?> GetAccountAsync(int userId, DateTime now, CancellationToken ct) => Task.FromResult<BillingAccount?>(new BillingAccount("Employer", "Company", [], [], null, 0));
    public Task<BillingOrder?> FindActiveOrderAsync(int userId, DateTime now, CancellationToken ct) => Task.FromResult<BillingOrder?>(null);
    public Task<BillingOrder?> FindPendingOrderAsync(int userId, DateTime now, CancellationToken ct) => Task.FromResult<BillingOrder?>(null);
    public Task CreateOrderAsync(BillingOrder order, CancellationToken ct) => Task.CompletedTask;
    public Task AttachSessionAsync(string orderId, string sessionId, CancellationToken ct) => Task.CompletedTask;
    public Task<PaymentOutcome> MarkPaidAsync(CheckoutPayment payment, DateTime now, CancellationToken ct) => Task.FromResult(PaymentOutcome.Mismatch);
    public Task<FeatureOutcome> FeatureAsync(int userId, int jobId, DateTime now, CancellationToken ct) => Task.FromResult(FeatureOutcome.NoPlan);
    public Task<IReadOnlyList<int>> ListFeaturedJobIdsAsync(DateTime now, CancellationToken ct) => Task.FromResult<IReadOnlyList<int>>([]);
}
