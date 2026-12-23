using System.Text.Json;
using JobHot.Application.Common;

namespace JobHot.Application.Billing;

public sealed record BillingView(
    string Name,
    string Company,
    bool Ready,
    string Plan,
    DateTime? Expires,
    int Left,
    IReadOnlyList<BillingJob> Jobs,
    IReadOnlyList<BillingReceipt> History);

/// <summary>
/// Employer plans and featured placements (FEAT-20). Money only moves through the payment provider: a purchase starts a hosted checkout page, and the plan is granted
/// solely when the provider's signed webhook says that exact order was paid. A redirect back to the site never grants anything. Identity, role and job ownership come
/// from the API's own tables, so there is no second service to trust.
/// </summary>
public sealed class BillingService(IBillingRepository repository, IPaymentGateway gateway, TimeProvider clock)
{
    private static readonly Error NotConfigured = new(ErrorKind.Conflict, "billing.not_configured", "Thanh toán chưa được cấu hình.");
    private static readonly Error InvalidSelection = new(ErrorKind.Validation, "billing.invalid_selection", "Lựa chọn gói không hợp lệ.");
    private static readonly Error ActivePlan = new(ErrorKind.Conflict, "billing.active_plan", "Bạn đang có một gói còn hiệu lực.");
    private static readonly Error Verifying = new(ErrorKind.Conflict, "billing.verifying", "Thanh toán đang được xác minh. Vui lòng tải lại sau ít phút.");
    private static readonly Error NoPlan = new(ErrorKind.Forbidden, "billing.no_plan", "Cần có gói trả phí và một tin đang tuyển.");
    private static readonly Error NoCredits = new(ErrorKind.Conflict, "billing.no_credits", "Bạn đã dùng hết lượt nổi bật.");
    private static readonly Error AlreadyFeatured = new(ErrorKind.Conflict, "billing.already_featured", "Tin này đang được nổi bật.");
    private static readonly Error Busy = new(ErrorKind.Conflict, "billing.busy", "Hệ thống đang bận. Vui lòng thử lại.");
    private static readonly Error EmployerOnly = new(ErrorKind.Forbidden, "billing.employer_only", "Chỉ nhà tuyển dụng mới dùng được tính năng này.");

    private DateTime Now => clock.GetUtcNow().UtcDateTime;

    public async Task<Result<BillingView>> GetAsync(int userId, CancellationToken ct)
    {
        var now = Now;
        var account = await repository.GetAccountAsync(userId, now, ct);
        if (account is null) return EmployerOnly;

        var plan = account.Active is null ? BillingCatalog.Free : BillingCatalog.ByName(account.Active.Plan);
        var left = plan.Credits * (account.Active?.Months ?? 1) - account.Used;
        return Result<BillingView>.Success(new BillingView(account.Name, account.Company, gateway.Enabled, plan.Name, account.Active?.ExpiresAt, Math.Max(0, left), account.Jobs, account.History));
    }

    /// <summary>Starts (or resumes) a checkout and returns the provider's hosted page address.</summary>
    public async Task<Result<string>> PurchaseAsync(int userId, string? planName, int months, CancellationToken ct)
    {
        var plan = BillingCatalog.Paid(planName);
        if (plan is null || !BillingCatalog.ValidMonths(months)) return InvalidSelection;
        if (!gateway.Enabled) return NotConfigured;

        var now = Now;
        if (await repository.FindActiveOrderAsync(userId, now, ct) is not null) return ActivePlan;

        var amount = BillingCatalog.Quote(plan.Price, months);
        var pending = await repository.FindPendingOrderAsync(userId, now, ct);
        if (pending?.SessionId is { } oldSession)
        {
            var old = await gateway.GetCheckoutAsync(oldSession, ct);
            if (old?.Status == "complete") return Verifying;
            if (old?.Status == "open")
            {
                if (pending.Plan == plan.Name && pending.Months == months && pending.Amount == amount && old.Url is { } resume) return Result<string>.Success(resume);
                await gateway.ExpireCheckoutAsync(old.Id, ct);
            }
        }

        var order = new BillingOrder(Guid.NewGuid().ToString(), userId, plan.Name, months, amount, null, null, null, now);
        await repository.CreateOrderAsync(order, ct);
        var session = await gateway.CreateCheckoutAsync(new NewCheckout(order.Id, $"JobHot {plan.Name} · {months * 30} ngày", amount), ct);
        if (session.Url is not { } url) throw new InvalidOperationException("The payment provider returned no checkout address.");

        await repository.AttachSessionAsync(order.Id, session.Id, ct);
        return Result<string>.Success(url);
    }

    public async Task<Result<bool>> FeatureAsync(int userId, int jobId, CancellationToken ct)
    {
        var outcome = await repository.FeatureAsync(userId, jobId, Now, ct);
        return outcome switch
        {
            FeatureOutcome.Featured => Result<bool>.Success(true),
            FeatureOutcome.AlreadyFeatured => AlreadyFeatured,
            FeatureOutcome.NoCredits => NoCredits,
            FeatureOutcome.Busy => Busy,
            _ => NoPlan,
        };
    }

    public Task<IReadOnlyList<int>> FeaturedAsync(CancellationToken ct) => repository.ListFeaturedJobIdsAsync(Now, ct);

    public enum WebhookOutcome { Ignored, Processed, BadSignature, BadPayload, Rejected }

    /// <summary>
    /// The provider's callback. The signature is checked against the raw body first; only then is anything parsed. A paid event is applied once (replays are harmless).
    /// <see cref="WebhookOutcome.Rejected"/> (a payment that does not match its order) must answer an error so the provider keeps retrying and a person looks at it.
    /// </summary>
    public async Task<WebhookOutcome> HandleWebhookAsync(string payload, string? signature, CancellationToken ct)
    {
        if (!gateway.Enabled || !gateway.VerifyWebhook(payload, signature, clock.GetUtcNow())) return WebhookOutcome.BadSignature;

        CheckoutPayment? payment;
        try
        {
            payment = StripeWebhook.ParseCheckoutPayment(payload);
        }
        catch (JsonException)
        {
            return WebhookOutcome.BadPayload;
        }

        if (payment is null || payment.PaymentStatus != "paid" || payment.Mode != "payment") return WebhookOutcome.Ignored;

        var outcome = await repository.MarkPaidAsync(payment, Now, ct);
        return outcome == PaymentOutcome.Mismatch ? WebhookOutcome.Rejected : WebhookOutcome.Processed;
    }
}
