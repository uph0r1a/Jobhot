using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Interviews;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

internal static class InterviewEndpoints
{
    internal record InterviewResponse(int Revision, bool Accept);

    internal static void MapInterviews(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/interviews");
        group.RequireRoles(UserRole.User, UserRole.Employer);
        group.AddEndpointFilter(async (context, next) =>
        {
            context.HttpContext.Response.Headers.CacheControl = "private, no-store";
            return await next(context);
        });

        group.MapGet("/{id:int}", async (int id, ClaimsPrincipal user, [FromServices] InterviewService service, CancellationToken ct) =>
        {
            var result = await service.GetAsync(user.GetId(), id, ct);
            return result.IsSuccess ? Results.Ok(result.Value) : ErrorResults.Problem(result.Error);
        })
            .Produces<InterviewView>()
            .Problems(404);
        group.MapPut("/{id:int}", async (int id, ProposeInterview input, ClaimsPrincipal user, [FromServices] InterviewService service, CancellationToken ct) =>
            await service.ProposeAsync(user.GetId(), id, input, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .WithMetadata(new RequestSizeLimitAttribute(16384))
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400, 404, 409);
        group.MapPost("/{id:int}/response", async (int id, InterviewResponse input, ClaimsPrincipal user, [FromServices] InterviewService service, CancellationToken ct) =>
            await service.RespondAsync(user.GetId(), id, input.Revision, input.Accept, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400, 404, 409);
        group.MapGet("/{id:int}/calendar", async (int id, ClaimsPrincipal user, [FromServices] InterviewService service, CancellationToken ct) =>
        {
            var result = await service.CalendarAsync(user.GetId(), id, ct);
            return result.IsSuccess ? Results.File(result.Value, "text/calendar; charset=utf-8", $"phong-van-{id}.ics") : ErrorResults.Problem(result.Error);
        })
            .Produces<Stream>(StatusCodes.Status200OK, "text/calendar")
            .Problems(404);
    }
}
