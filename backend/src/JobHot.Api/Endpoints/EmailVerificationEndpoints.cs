using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

internal static class EmailVerificationEndpoints
{
    internal record ConfirmBody(string? Token);
    internal record VerificationStatus(bool Required);

    internal static void MapEmailVerification(this RouteGroupBuilder api)
    {
        // Public: the link is opened from a mailbox, often on another device. It is rate-limited with the other /auth routes.
        api.MapPost("/auth/verify-email", async (ConfirmBody body, [FromServices] EmailVerificationService service, CancellationToken ct) =>
            await service.ConfirmAsync(body.Token, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .WithMetadata(new RequestSizeLimitAttribute(2048))
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400);

        var verification = api.MapGroup("/email-verification");
        verification.RequireRoles(UserRole.User, UserRole.Employer);
        verification.MapGet("", async (ClaimsPrincipal user, [FromServices] EmailVerificationService service, CancellationToken ct) =>
            Results.Ok(new VerificationStatus(await service.IsRequiredAsync(user.GetId(), ct))))
            .Produces<VerificationStatus>();
        verification.MapPost("/resend", async (ClaimsPrincipal user, [FromServices] EmailVerificationService service, CancellationToken ct) =>
            await service.ResendAsync(user.GetId(), ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .Produces(StatusCodes.Status204NoContent)
            .Problems(409);
    }

    /// <summary>Refuses the route while the signed-in account has not confirmed its address.</summary>
    internal static RouteHandlerBuilder RequiresVerifiedEmail(this RouteHandlerBuilder route) =>
        route.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            var service = http.RequestServices.GetRequiredService<EmailVerificationService>();
            return await service.IsRequiredAsync(http.User.GetId(), http.RequestAborted)
                ? ErrorResults.Problem(new Error(ErrorKind.Forbidden, "auth.email_unverified", "Hãy xác nhận email trước (xem trang Cài đặt)."))
                : await next(context);
        });
}
