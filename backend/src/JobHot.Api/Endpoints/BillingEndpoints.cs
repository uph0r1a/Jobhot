using System.Security.Claims;
using System.Text;
using System.Text.Json;
using JobHot.Api.Infrastructure;
using JobHot.Application.Billing;
using JobHot.Application.Common;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

/// <summary>FEAT-20: employer plans and featured placements. Replaces the separate Node + PostgreSQL billing service; the identity, role and job ownership checks are the API's own.</summary>
internal static class BillingEndpoints
{
    internal record PurchaseInput(string? Plan, int Months);

    internal record FeatureInput(int Job);

    internal record PurchaseResponse(string Url);

    private static readonly Error BadSignature = new(ErrorKind.Validation, "billing.bad_signature", "Chữ ký webhook không hợp lệ.");
    private static readonly Error BadPayload = new(ErrorKind.Validation, "billing.bad_payload", "Nội dung webhook không hợp lệ.");
    private static readonly Error PaymentMismatch = new(ErrorKind.Conflict, "billing.payment_mismatch", "Khoản thanh toán không khớp với đơn hàng.");

    internal static void MapBilling(this RouteGroupBuilder api)
    {
        // Anonymous: the list of featured job ids (the search page re-orders its own results with it) and the payment provider's signed callback.
        var open = api.MapGroup("/billing");
        open.MapGet("/featured", async ([FromServices] BillingService billing, HttpContext http, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "public, max-age=30";
            return Results.Ok(await billing.FeaturedAsync(ct));
        })
            .Produces<IReadOnlyList<int>>();
        open.MapPost("/webhook", async (HttpRequest request, [FromServices] BillingService billing, CancellationToken ct) =>
        {
            // The signature covers the exact bytes, so the body is read as text and never re-serialised.
            using var reader = new StreamReader(request.Body, Encoding.UTF8);
            var payload = await reader.ReadToEndAsync(ct);
            var outcome = await billing.HandleWebhookAsync(payload, request.Headers["Stripe-Signature"].ToString(), ct);
            return outcome switch
            {
                BillingService.WebhookOutcome.BadSignature => ErrorResults.Problem(BadSignature),
                BillingService.WebhookOutcome.BadPayload => ErrorResults.Problem(BadPayload),
                BillingService.WebhookOutcome.Rejected => ErrorResults.Problem(PaymentMismatch),
                _ => Results.NoContent(),
            };
        }).WithMetadata(new RequestSizeLimitAttribute(65536))
            // bound by hand (the signature covers the raw bytes); any content type still reaches the handler
            .Accepts<JsonElement>("application/json", "*/*")
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400, 409);

        var mine = api.MapGroup("/billing");
        mine.RequireRoles(UserRole.Employer);
        mine.AddEndpointFilter(async (context, next) =>
        {
            context.HttpContext.Response.Headers.CacheControl = "private, no-store";
            return await next(context);
        });
        mine.MapGet("", async (ClaimsPrincipal user, [FromServices] BillingService billing, CancellationToken ct) =>
        {
            var result = await billing.GetAsync(user.GetId(), ct);
            return result.IsSuccess ? Results.Ok(result.Value) : ErrorResults.Problem(result.Error);
        })
            .Produces<BillingView>();
        mine.MapPost("/purchase", async (PurchaseInput input, ClaimsPrincipal user, [FromServices] BillingService billing, CancellationToken ct) =>
        {
            var result = await billing.PurchaseAsync(user.GetId(), input.Plan, input.Months, ct);
            return result.IsSuccess ? Results.Ok(new PurchaseResponse(result.Value!)) : ErrorResults.Problem(result.Error);
        }).WithMetadata(new RequestSizeLimitAttribute(1024))
            .Produces<PurchaseResponse>()
            .Problems(400, 409);
        mine.MapPost("/feature", async (FeatureInput input, ClaimsPrincipal user, [FromServices] BillingService billing, CancellationToken ct) =>
        {
            var result = await billing.FeatureAsync(user.GetId(), input.Job, ct);
            return result.IsSuccess ? Results.NoContent() : ErrorResults.Problem(result.Error);
        }).WithMetadata(new RequestSizeLimitAttribute(1024))
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400, 403, 409);
    }
}
