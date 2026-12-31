using System.Text.Json;
using JobHot.Application.Billing;
using JobHot.Application.Common;

namespace JobHot.Application.Tests;

/// <summary>
/// FEAT-20: the Stripe path of <see cref="BillingService"/> with a fake gateway and repository. The signature check is the real <see cref="StripeWebhook"/>.
/// What only the database enforces (pay once, expiry, ownership, credits) is in <c>BillingRepositoryTests</c> of the Infrastructure tests.
/// </summary>
public sealed class BillingServiceTests
{
    private const string Secret = "whsec_unit_test_only";
    private static readonly DateTimeOffset Now = new(2026, 12, 24, 8, 0, 0, TimeSpan.Zero);

    private static string Event(string status = "paid", string type = "checkout.session.completed", string mode = "payment") =>
        JsonSerializer.Serialize(new
        {
            type,
            data = new { @object = new { id = "cs_1", payment_status = status, mode, amount_total = 499_000, currency = "vnd", metadata = new { order = "order-1" } } },
        });

    private static (BillingService Service, FakeRepository Repository, FakeStripe Gateway) Build(bool enabled = true)
    {
        var repository = new FakeRepository();
        var gateway = new FakeStripe(enabled);
        return (new BillingService(repository, gateway, new FixedClock()), repository, gateway);
    }

    [Fact]
    public async Task A_correctly_signed_paid_event_reaches_the_repository_once_per_delivery_and_a_replay_is_still_answered_as_processed()
    {
        var (service, repository, _) = Build();
        var payload = Event();
        var signature = StripeWebhook.Sign(payload, Secret, Now);

        Assert.Equal(BillingService.WebhookOutcome.Processed, await service.HandleWebhookAsync(payload, signature, CancellationToken.None));
        repository.Outcome = PaymentOutcome.AlreadyPaid;
        Assert.Equal(BillingService.WebhookOutcome.Processed, await service.HandleWebhookAsync(payload, signature, CancellationToken.None));

        Assert.Equal(2, repository.Payments.Count);
        Assert.Equal(new CheckoutPayment("cs_1", "paid", "payment", 499_000, "vnd", "order-1"), repository.Payments[0]);
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("tampered")]
    [InlineData("wrong-secret")]
    [InlineData("too-old")]
    [InlineData("from-the-future")]
    [InlineData("garbage")]
    public async Task A_signature_that_does_not_prove_the_payload_changes_nothing(string fault)
    {
        var (service, repository, _) = Build();
        var payload = Event();
        var signature = fault switch
        {
            "missing" => null,
            "wrong-secret" => StripeWebhook.Sign(payload, "whsec_other", Now),
            "too-old" => StripeWebhook.Sign(payload, Secret, Now - StripeWebhook.Tolerance - TimeSpan.FromSeconds(1)),
            "from-the-future" => StripeWebhook.Sign(payload, Secret, Now + StripeWebhook.Tolerance + TimeSpan.FromSeconds(1)),
            "garbage" => "t=abc,v1=zz",
            _ => StripeWebhook.Sign(payload, Secret, Now),
        };
        if (fault == "tampered") payload = payload.Replace("499000", "1", StringComparison.Ordinal);

        Assert.Equal(BillingService.WebhookOutcome.BadSignature, await service.HandleWebhookAsync(payload, signature, CancellationToken.None));
        Assert.Empty(repository.Payments);
    }

    [Fact]
    public async Task One_valid_signature_among_several_is_enough_as_during_a_secret_rotation()
    {
        var (service, _, _) = Build();
        var payload = Event();
        var good = StripeWebhook.Sign(payload, Secret, Now);
        var header = good.Replace(",v1=", ",v1=" + new string('0', 64) + ",v1=", StringComparison.Ordinal);

        Assert.Equal(BillingService.WebhookOutcome.Processed, await service.HandleWebhookAsync(payload, header, CancellationToken.None));
    }

    [Theory]
    [InlineData("unpaid", "checkout.session.completed", "payment")]
    [InlineData("paid", "checkout.session.expired", "payment")]
    [InlineData("paid", "checkout.session.completed", "subscription")]
    public async Task Other_events_and_unpaid_sessions_are_ignored(string status, string type, string mode)
    {
        var (service, repository, _) = Build();
        var payload = Event(status, type, mode);

        Assert.Equal(BillingService.WebhookOutcome.Ignored, await service.HandleWebhookAsync(payload, StripeWebhook.Sign(payload, Secret, Now), CancellationToken.None));
        Assert.Empty(repository.Payments);
    }

    [Fact]
    public async Task A_payment_that_does_not_match_its_order_is_rejected_and_a_signed_non_event_is_a_bad_payload()
    {
        var (service, repository, _) = Build();
        repository.Outcome = PaymentOutcome.Mismatch;
        var payload = Event();

        Assert.Equal(BillingService.WebhookOutcome.Rejected, await service.HandleWebhookAsync(payload, StripeWebhook.Sign(payload, Secret, Now), CancellationToken.None));
        Assert.Equal(BillingService.WebhookOutcome.BadPayload, await service.HandleWebhookAsync("[1]", StripeWebhook.Sign("[1]", Secret, Now), CancellationToken.None));
    }

    [Fact]
    public async Task With_no_provider_configured_nothing_is_accepted_or_sold()
    {
        var (service, repository, _) = Build(enabled: false);
        var payload = Event();

        Assert.Equal(BillingService.WebhookOutcome.BadSignature, await service.HandleWebhookAsync(payload, StripeWebhook.Sign(payload, Secret, Now), CancellationToken.None));
        var purchase = await service.PurchaseAsync(1, "Pro", 1, CancellationToken.None);
        Assert.Equal("billing.not_configured", purchase.Error!.Code);
        Assert.Empty(repository.Orders);
    }

    [Fact]
    public async Task Buying_creates_an_order_for_the_quoted_price_and_buying_again_resumes_the_same_checkout()
    {
        var (service, repository, gateway) = Build();

        var first = await service.PurchaseAsync(1, "Pro", 12, CancellationToken.None);
        var second = await service.PurchaseAsync(1, "Pro", 12, CancellationToken.None);

        Assert.Equal(first.Value, second.Value);
        var order = Assert.Single(repository.Orders);
        Assert.Equal(499_000 * 12 * 8 / 10, order.Amount);
        Assert.Equal("cs_1", order.SessionId);
        Assert.Empty(gateway.Expired);

        await service.PurchaseAsync(1, "Business", 1, CancellationToken.None);
        Assert.Equal("cs_1", Assert.Single(gateway.Expired));
        Assert.Equal(2, repository.Orders.Count);
    }

    [Fact]
    public async Task An_account_that_is_not_an_employer_gets_no_billing_view()
    {
        var (service, repository, _) = Build();
        repository.Account = null;

        var view = await service.GetAsync(1, CancellationToken.None);

        Assert.Equal("billing.employer_only", view.Error!.Code);
        Assert.Equal(ErrorKind.Forbidden, view.Error.Kind);
    }

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class FakeStripe(bool enabled) : IPaymentGateway
    {
        private int _next;

        public List<string> Expired { get; } = [];

        public bool Enabled => enabled;

        public Task<CheckoutSession> CreateCheckoutAsync(NewCheckout checkout, CancellationToken ct) => Task.FromResult(Open($"cs_{++_next}"));

        public Task<CheckoutSession?> GetCheckoutAsync(string sessionId, CancellationToken ct) => Task.FromResult<CheckoutSession?>(Open(sessionId));

        public Task ExpireCheckoutAsync(string sessionId, CancellationToken ct)
        {
            Expired.Add(sessionId);
            return Task.CompletedTask;
        }

        public bool VerifyWebhook(string payload, string? signatureHeader, DateTimeOffset now) => StripeWebhook.Verify(payload, signatureHeader, Secret, now);

        private static CheckoutSession Open(string id) => new(id, "open", $"https://checkout.example/{id}");
    }

    private sealed class FakeRepository : IBillingRepository
    {
        public List<CheckoutPayment> Payments { get; } = [];
        public List<BillingOrder> Orders { get; } = [];
        public PaymentOutcome Outcome { get; set; } = PaymentOutcome.Paid;
        public BillingAccount? Account { get; set; } = new("Employer", "Company", [], [], null, 0);

        public Task<BillingAccount?> GetAccountAsync(int userId, DateTime now, CancellationToken ct) => Task.FromResult(Account);

        public Task<BillingOrder?> FindActiveOrderAsync(int userId, DateTime now, CancellationToken ct) => Task.FromResult<BillingOrder?>(null);

        public Task<BillingOrder?> FindPendingOrderAsync(int userId, DateTime now, CancellationToken ct) =>
            Task.FromResult(Orders.LastOrDefault(order => order.UserId == userId && order.SessionId is not null));

        public Task CreateOrderAsync(BillingOrder order, CancellationToken ct)
        {
            Orders.Add(order);
            return Task.CompletedTask;
        }

        public Task AttachSessionAsync(string orderId, string sessionId, CancellationToken ct)
        {
            var index = Orders.FindIndex(order => order.Id == orderId);
            Orders[index] = Orders[index] with { SessionId = sessionId };
            return Task.CompletedTask;
        }

        public Task<PaymentOutcome> MarkPaidAsync(CheckoutPayment payment, DateTime now, CancellationToken ct)
        {
            Payments.Add(payment);
            return Task.FromResult(Outcome);
        }

        public Task<FeatureOutcome> FeatureAsync(int userId, int jobId, DateTime now, CancellationToken ct) => Task.FromResult(FeatureOutcome.NoPlan);

        public Task<IReadOnlyList<int>> ListFeaturedJobIdsAsync(DateTime now, CancellationToken ct) => Task.FromResult<IReadOnlyList<int>>([]);
    }
}
