using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Seekers;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

/// <summary>FEAT-14: a seeker opts in; a verified employer searches and writes through the platform.</summary>
internal static class SeekerSearchEndpoints
{
    internal record OpenInput(bool Open);

    internal record ContactInput(string? Message);

    internal static void MapSeekerSearch(this RouteGroupBuilder api)
    {
        var openToWork = api.MapGroup("/me/open-to-work");
        openToWork.RequireRoles(UserRole.User);

        openToWork.MapGet("", async (ClaimsPrincipal user, [FromServices] SeekerSearchService service, CancellationToken ct) =>
            TypedResults.Ok(new OpenInput(await service.IsOpenAsync(user.GetId(), ct))));

        openToWork.MapPut("", async (OpenInput input, ClaimsPrincipal user, [FromServices] SeekerSearchService service, CancellationToken ct) =>
        {
            await service.SetOpenAsync(user.GetId(), input.Open, ct);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent).Problems(400)
            .RequiresConsent(context => context.Arguments.OfType<OpenInput>().Any(input => input.Open));

        var employer = api.MapGroup("/employer/seekers");
        employer.RequireRoles(UserRole.Employer);

        employer.MapGet("", async (string? q, string? industry, string? experience, string? location, ClaimsPrincipal user, [FromServices] SeekerSearchService service, CancellationToken ct) =>
        {
            var found = await service.SearchAsync(user.GetId(), new SeekerFilter(q, industry, experience, location), ct);
            return found.IsSuccess ? Results.Ok(found.Value) : ErrorResults.Problem(found.Error);
        }).Produces<IReadOnlyList<OpenSeeker>>().Problems(400);

        employer.MapPost("/{id:int}/contact", async (int id, ContactInput input, ClaimsPrincipal user, [FromServices] SeekerSearchService service, CancellationToken ct) =>
            await service.ContactAsync(user.GetId(), id, input.Message, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .Produces(StatusCodes.Status204NoContent).Problems(400, 404, 409)
            .RequiresConsent();
    }
}
