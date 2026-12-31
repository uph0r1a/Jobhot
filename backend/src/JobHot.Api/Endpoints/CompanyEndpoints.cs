using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Common;
using JobHot.Application.Companies;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

/// <summary>NEW-148 and NEW-185: the public company directory and a seeker's followed companies.</summary>
internal static class CompanyEndpoints
{
    internal record CompanySummaryDto(int Id, string Name, string? Logo, int OpenJobs, IReadOnlyList<string> Locations)
    {
        internal static CompanySummaryDto From(CompanySummary c) => new(c.Id, c.Name, c.Logo, c.OpenJobs, c.Locations);
    }

    internal record CompanyProfileDto(int Id, string Name, string? Logo, string? Industry, string? Website, string? Size, string? Address, string? Description, int OpenJobs)
    {
        internal static CompanyProfileDto From(CompanyProfile c) => new(c.Id, c.Name, c.Logo, c.Industry, c.Website, c.Size, c.Address, c.Description, c.OpenJobs);
    }

    private static readonly Error NotFound = new(ErrorKind.NotFound, "company.not_found", "Không tìm thấy công ty.");

    internal static void MapCompanies(this RouteGroupBuilder api)
    {
        api.MapGet("/companies", async (string? search, int? page, int? pageSize, [FromServices] CompanyService service, CancellationToken ct) =>
        {
            var (current, size) = (Paging.Page(page), Paging.Size(pageSize));
            var result = await service.ListAsync(search, current, size, ct);
            return TypedResults.Ok(new PagedDto<CompanySummaryDto>(result.Items.Select(CompanySummaryDto.From).ToList(), current, size, result.Total));
        }).Problems(400);

        api.MapGet("/companies/{id:int}", async (int id, [FromServices] CompanyService service, CancellationToken ct) =>
        {
            var company = await service.FindAsync(id, ct);
            return company is null ? ErrorResults.Problem(NotFound) : Results.Ok(CompanyProfileDto.From(company));
        }).Produces<CompanyProfileDto>()
            .Problems(404);

        api.MapGet("/companies/{id:int}/jobs", async (int id, int? page, int? pageSize, [FromServices] CompanyService service, TimeProvider clock, CancellationToken ct) =>
        {
            var (current, size) = (Paging.Page(page), Paging.Size(pageSize));
            var result = await service.ListOpenJobsAsync(id, current, size, ct);
            return TypedResults.Ok(new PagedDto<JobDto>(result.Items.Select(j => JobDto.From(j, JobCalendar.Today(clock))).ToList(), current, size, result.Total));
        }).Problems(400);

        var followed = api.MapGroup("/me/followed-companies");
        followed.RequireRoles(UserRole.User);

        followed.MapGet("", async (ClaimsPrincipal user, [FromServices] CompanyService service, CancellationToken ct) =>
            TypedResults.Ok((await service.ListFollowedAsync(user.GetId(), ct)).Select(CompanySummaryDto.From).ToList()));

        followed.MapGet("/jobs", async (int? page, int? pageSize, ClaimsPrincipal user, [FromServices] CompanyService service, TimeProvider clock, CancellationToken ct) =>
        {
            var (current, size) = (Paging.Page(page), Paging.Size(pageSize));
            var result = await service.ListFollowedJobsAsync(user.GetId(), current, size, ct);
            return TypedResults.Ok(new PagedDto<JobDto>(result.Items.Select(j => JobDto.From(j, JobCalendar.Today(clock))).ToList(), current, size, result.Total));
        }).Problems(400);

        followed.MapPut("/{id:int}", async (int id, ClaimsPrincipal user, [FromServices] CompanyService service, CancellationToken ct) =>
            await service.FollowAsync(user.GetId(), id, ct) switch
            {
                FollowOutcome.Done => Results.NoContent(),
                FollowOutcome.LimitReached => ErrorResults.Problem(new Error(ErrorKind.Conflict, "company.follow_limit", $"Bạn chỉ theo dõi được tối đa {CompanyService.MaxFollowed} công ty.")),
                _ => ErrorResults.Problem(NotFound),
            })
            .Produces(StatusCodes.Status204NoContent)
            .Problems(404, 409);

        followed.MapDelete("/{id:int}", async (int id, ClaimsPrincipal user, [FromServices] CompanyService service, CancellationToken ct) =>
        {
            await service.UnfollowAsync(user.GetId(), id, ct);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent);
    }
}
