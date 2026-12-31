using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Notifications;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

/// <summary>FEAT-16: the signed-in person's own notifications, for every role.</summary>
internal static class NotificationEndpoints
{
    internal record NotificationList(IReadOnlyList<Notification> Items, int Page, int PageSize, int Total, int Unread);

    /// <summary><c>ids</c> left out or null = mark everything read.</summary>
    internal record ReadInput(IReadOnlyList<int>? Ids);

    internal static void MapNotifications(this RouteGroupBuilder api)
    {
        var notifications = api.MapGroup("/me/notifications");
        notifications.RequireRoles(UserRole.User, UserRole.Employer, UserRole.Admin);
        notifications.AddEndpointFilter(async (context, next) =>
        {
            context.HttpContext.Response.Headers.CacheControl = "private, no-store";
            return await next(context);
        });

        notifications.MapGet("", async (int? page, int? pageSize, ClaimsPrincipal user, [FromServices] NotificationService service, CancellationToken ct) =>
        {
            var size = JobHot.Application.Common.Paging.Size(pageSize);
            var found = await service.ListAsync(user.GetId(), page, size, ct);
            return TypedResults.Ok(new NotificationList(found.Items, JobHot.Application.Common.Paging.Page(page), size, found.Total, found.Unread));
        })
            .Problems(400);

        notifications.MapPost("/read", async (ReadInput input, ClaimsPrincipal user, [FromServices] NotificationService service, CancellationToken ct) =>
        {
            await service.MarkReadAsync(user.GetId(), input.Ids, ct);
            return Results.NoContent();
        }).WithMetadata(new RequestSizeLimitAttribute(4096))
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400);
    }
}
