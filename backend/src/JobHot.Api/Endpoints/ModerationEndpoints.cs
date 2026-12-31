using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Admin;
using JobHot.Application.Files;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

internal static class ModerationEndpoints
{
    internal record ReportBody(string? Reason);
    internal record ReportDto(int Id, int JobId, string Title, string Company, string ReporterEmail, string Reason, string CreatedAt);

    internal static void MapModeration(this RouteGroupBuilder api)
    {
        var reports = api.MapGroup("/jobs/{id:int}/report");
        reports.RequireRoles(UserRole.User);
        reports.MapPost("", async (int id, ReportBody body, ClaimsPrincipal user, [FromServices] ModerationService service, CancellationToken ct) =>
            await service.ReportAsync(user.GetId(), id, body.Reason, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .WithMetadata(new RequestSizeLimitAttribute(4096))
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400, 404);

        var admin = api.MapGroup("/admin");
        admin.RequireRoles(UserRole.Admin);
        admin.MapGet("/reports", async (int? page, int? pageSize, [FromServices] ModerationService service, CancellationToken ct) =>
        {
            var current = Math.Max(1, page ?? 1);
            var size = Math.Clamp(pageSize ?? 20, 1, 100);
            var result = await service.ListReportsAsync(current, size, ct);
            var items = result.Items.Select(r => new ReportDto(r.Id, r.JobId, r.Title, r.Company, r.ReporterEmail, r.Reason,
                r.CreatedAt.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", System.Globalization.CultureInfo.InvariantCulture))).ToList();
            return TypedResults.Ok(new PagedDto<ReportDto>(items, current, size, result.Total));
        });
        admin.MapPost("/reports/{id:int}/dismiss", async (int id, ClaimsPrincipal user, [FromServices] ModerationService service, CancellationToken ct) =>
            await service.DismissAsync(user.GetId(), id, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent())
            .Produces(StatusCodes.Status204NoContent)
            .Problems(404);
        admin.MapGet("/insights", async ([FromServices] ModerationService service, CancellationToken ct) => Results.Ok(await service.InsightsAsync(ct)))
            .Produces<Insights>();
        admin.MapDelete("/users/{id:int}/logo", async (int id, ClaimsPrincipal user, CompanyLogoService logos, [FromServices] ModerationService service, CancellationToken ct) =>
        {
            var result = await logos.RemoveAsync(id, ct);
            if (!result.IsSuccess) return ErrorResults.Problem(result.Error);
            await service.RecordLogoRemovedAsync(user.GetId(), id, ct);
            return Results.NoContent();
        })
            .Produces(StatusCodes.Status204NoContent)
            .Problems(404);
    }
}
