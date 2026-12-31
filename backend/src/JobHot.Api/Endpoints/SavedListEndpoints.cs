using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Seeker;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

internal static class SavedListEndpoints
{
    internal record ListName(string? Name);
    internal record ListChoice(int? ListId);
    internal record CreatedList(int Id);

    internal static void MapSavedLists(this RouteGroupBuilder api)
    {
        var lists = api.MapGroup("/me/saved-lists");
        lists.RequireRoles(UserRole.User);
        lists.AddEndpointFilter(async (context, next) =>
        {
            context.HttpContext.Response.Headers.CacheControl = "private, no-store";
            return await next(context);
        });

        // At most SavedListService.MaxLists rows, so there is nothing to page.
        lists.MapGet("", async (ClaimsPrincipal user, [FromServices] SavedListService service, CancellationToken ct) =>
            Results.Ok(await service.ListAsync(user.GetId(), ct)))
            .Produces<SavedLists>();
        lists.MapPost("", async (ListName input, ClaimsPrincipal user, [FromServices] SavedListService service, CancellationToken ct) =>
        {
            var result = await service.CreateAsync(user.GetId(), input.Name, ct);
            return result.IsSuccess ? Results.Json(new CreatedList(result.Value), statusCode: StatusCodes.Status201Created) : ErrorResults.Problem(result.Error);
        })
            .Produces<CreatedList>(StatusCodes.Status201Created)
            .Problems(400, 409);
        lists.MapPatch("/{id:int}", async (int id, ListName input, ClaimsPrincipal user, [FromServices] SavedListService service, CancellationToken ct) =>
            await service.RenameAsync(user.GetId(), id, input.Name, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400, 404, 409);
        lists.MapDelete("/{id:int}", async (int id, ClaimsPrincipal user, [FromServices] SavedListService service, CancellationToken ct) =>
            await service.DeleteAsync(user.GetId(), id, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .Produces(StatusCodes.Status204NoContent)
            .Problems(404);
        lists.MapPut("/jobs/{jobId:int}", async (int jobId, ListChoice input, ClaimsPrincipal user, [FromServices] SavedListService service, CancellationToken ct) =>
            await service.AssignAsync(user.GetId(), jobId, input.ListId, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .Produces(StatusCodes.Status204NoContent)
            .Problems(404);
    }
}
