using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Push;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

/// <summary>NEW-225: web push subscriptions of the signed-in job seeker.</summary>
internal static class PushEndpoints
{
    internal record SubscriptionInput(string? Endpoint, string? P256dh, string? Auth);

    internal record EndpointInput(string? Endpoint);

    internal record PushKeyDto(string? PublicKey);

    internal record PushCheckDto(bool Subscribed);

    internal static void MapPush(this RouteGroupBuilder api)
    {
        var push = api.MapGroup("/me/push");
        push.RequireRoles(UserRole.User);

        // Null when the server has no VAPID keys: the page then offers nothing.
        push.MapGet("", ([FromServices] PushService service) => TypedResults.Ok(new PushKeyDto(service.PublicKey)));

        push.MapPut("/subscription", async (SubscriptionInput input, ClaimsPrincipal user, [FromServices] PushService service, CancellationToken ct) =>
        {
            var result = await service.SaveAsync(user.GetId(), user.GetSessionId(), input.Endpoint, input.P256dh, input.Auth, ct);
            return result.IsSuccess ? Results.NoContent() : ErrorResults.Problem(result.Error);
        }).WithMetadata(new RequestSizeLimitAttribute(4096))
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400);

        push.MapPost("/subscription/check", async (EndpointInput input, ClaimsPrincipal user, [FromServices] PushService service, CancellationToken ct) =>
            TypedResults.Ok(new PushCheckDto(await service.CheckAsync(user.GetId(), user.GetSessionId(), input.Endpoint, ct))))
            .WithMetadata(new RequestSizeLimitAttribute(4096));

        push.MapPost("/subscription/delete", async (EndpointInput input, ClaimsPrincipal user, [FromServices] PushService service, CancellationToken ct) =>
        {
            await service.DeleteAsync(user.GetId(), input.Endpoint, ct);
            return Results.NoContent();
        }).WithMetadata(new RequestSizeLimitAttribute(4096))
            .Produces(StatusCodes.Status204NoContent);
    }
}
