using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

/// <summary>SEC-20: consent for accounts that have no stored proof of it.</summary>
public static class ConsentEndpoints
{
    public record ConsentStatus(bool Required, string Version);

    public record ConsentInput(string? Version);

    public static void MapConsent(this RouteGroupBuilder api)
    {
        var consent = api.MapGroup("/me/consent");
        consent.RequireRoles(UserRole.User, UserRole.Employer);

        consent.MapGet("", async (ClaimsPrincipal user, [FromServices] ConsentService service, CancellationToken ct) =>
            TypedResults.Ok(new ConsentStatus(await service.IsRequiredAsync(user.GetId(), ct), LegalDocuments.Version)));

        consent.MapPost("", async (ConsentInput input, ClaimsPrincipal user, [FromServices] ConsentService service, CancellationToken ct) =>
            await service.AcceptAsync(user.GetId(), input.Version, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .Produces(StatusCodes.Status204NoContent)
            .Problems(409);
    }

    /// <summary>
    /// Refuses a route that takes in new personal data while the account has not agreed to the legal texts. <paramref name="applies"/> lets a
    /// route that can also switch something off stay open for that.
    /// </summary>
    internal static RouteHandlerBuilder RequiresConsent(this RouteHandlerBuilder route, Func<EndpointFilterInvocationContext, bool>? applies = null) =>
        route.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            var service = http.RequestServices.GetRequiredService<ConsentService>();
            return (applies?.Invoke(context) ?? true) && await service.IsRequiredAsync(http.User.GetId(), http.RequestAborted)
                ? ErrorResults.Problem(new Error(ErrorKind.Forbidden, "legal.consent_required", "Hãy đồng ý Điều khoản và Chính sách quyền riêng tư trước (xem trang Cài đặt)."))
                : await next(context);
        });
}
