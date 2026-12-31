using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Reminders;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

/// <summary>NEW-125: which reminders the signed-in person wants.</summary>
internal static class ReminderEndpoints
{
    internal static void MapReminders(this RouteGroupBuilder api)
    {
        var notifications = api.MapGroup("/me/reminders");
        notifications.RequireRoles(UserRole.User, UserRole.Employer, UserRole.Admin);

        notifications.MapGet("", async (ClaimsPrincipal user, [FromServices] ReminderService service, CancellationToken ct) =>
            TypedResults.Ok(await service.GetPreferencesAsync(user.GetId(), ct)));

        notifications.MapPut("", async (ReminderPreferences input, ClaimsPrincipal user, [FromServices] ReminderService service, CancellationToken ct) =>
        {
            await service.SavePreferencesAsync(user.GetId(), input, ct);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent).Problems(400);
    }
}
