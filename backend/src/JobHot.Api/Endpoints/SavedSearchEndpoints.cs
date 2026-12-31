using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Alerts;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

/// <summary>FEAT-15: a job seeker's saved searches and their e-mail alerts.</summary>
internal static class SavedSearchEndpoints
{
    internal record SavedSearchInput(string? Label, string? Query, bool Alerts);

    internal record AlertsInput(bool Alerts);

    internal record UnsubscribeInput(int Id, string? Token);

    internal record SavedSearchDto(int Id, string Label, string Query, bool Alerts)
    {
        internal static SavedSearchDto From(SavedSearch s) => new(s.Id, s.Label, s.Query, s.Alerts);
    }

    internal static void MapSavedSearches(this RouteGroupBuilder api)
    {
        var searches = api.MapGroup("/me/saved-searches");
        searches.RequireRoles(UserRole.User);

        searches.MapGet("", async (ClaimsPrincipal user, [FromServices] SavedSearchService service, CancellationToken ct) =>
            TypedResults.Ok((await service.ListAsync(user.GetId(), ct)).Select(SavedSearchDto.From).ToList()));

        searches.MapPost("", async (SavedSearchInput input, ClaimsPrincipal user, [FromServices] SavedSearchService service, CancellationToken ct) =>
        {
            var result = await service.SaveAsync(user.GetId(), input.Label, input.Query, input.Alerts, ct);
            return result.IsSuccess ? Results.Ok(SavedSearchDto.From(result.Value!)) : ErrorResults.Problem(result.Error);
        }).WithMetadata(new RequestSizeLimitAttribute(4096))
            .Produces<SavedSearchDto>()
            .Problems(400, 409);

        searches.MapPut("/{id:int}/alerts", async (int id, AlertsInput input, ClaimsPrincipal user, [FromServices] SavedSearchService service, CancellationToken ct) =>
        {
            var result = await service.SetAlertsAsync(user.GetId(), id, input.Alerts, ct);
            return result.IsSuccess ? Results.Ok(SavedSearchDto.From(result.Value!)) : ErrorResults.Problem(result.Error);
        }).WithMetadata(new RequestSizeLimitAttribute(1024))
            .Produces<SavedSearchDto>()
            .Problems(400, 404);

        searches.MapDelete("/{id:int}", async (int id, ClaimsPrincipal user, [FromServices] SavedSearchService service, CancellationToken ct) =>
        {
            await service.DeleteAsync(user.GetId(), id, ct);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent);

        // Anonymous: the reader of a mail need not be signed in. The token is a keyed hash, so ids cannot be guessed into other people's alerts.
        api.MapPost("/alerts/unsubscribe", async (UnsubscribeInput input, [FromServices] SavedSearchService service, CancellationToken ct) =>
        {
            var result = await service.UnsubscribeAsync(input.Id, input.Token, ct);
            return result.IsSuccess ? Results.NoContent() : ErrorResults.Problem(result.Error);
        }).WithMetadata(new RequestSizeLimitAttribute(1024))
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400);
    }
}
