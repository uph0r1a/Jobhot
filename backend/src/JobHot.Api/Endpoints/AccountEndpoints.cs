using JobHot.Application.Auth;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Options;
using JobHot.Api.Infrastructure;
using JobHot.Application.Account;

namespace JobHot.Api.Endpoints;

public sealed record ChangePasswordBody(string? CurrentPassword, string? NewPassword, bool RememberMe = false);

public sealed record ChangeEmailBody(string? Email, string? Password);

public sealed record ConfirmEmailBody(string? Code);

public sealed record DeleteAccountBody(string? Password);

public sealed record SessionDto(string Id, string UserAgent, DateTime CreatedAt, bool Current);

public sealed record EmailDto(string Email);

internal static class AccountEndpoints
{
    internal static void MapAccount(this RouteGroupBuilder api)
    {
        var account = api.MapGroup("/me/account");
        account.RequireRoles();

        account.MapGet("/sessions", async (ClaimsPrincipal user, AccountService service, CancellationToken ct) =>
            TypedResults.Ok((await service.ListSessionsAsync(user.GetId(), ct))
                .Select(s => new SessionDto(s.Id, s.UserAgent, DateTime.SpecifyKind(s.CreatedAt, DateTimeKind.Utc), s.Id == user.GetSessionId())).ToList()));

        account.MapDelete("/sessions/{id}", async (string id, ClaimsPrincipal user, AccountService service, CancellationToken ct) =>
        {
            await service.EndSessionAsync(user.GetId(), id, ct);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent);

        account.MapDelete("/sessions", async (ClaimsPrincipal user, HttpContext http, AccountService service, CancellationToken ct) =>
        {
            await service.EndAllSessionsAsync(user.GetId(), ct);
            SessionCookie.Clear(http);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent);

        account.MapPut("/language", async (LanguageBody body, ClaimsPrincipal user, LanguagePreferenceService service, CancellationToken ct) =>
        {
            var result = await service.SetAsync(user.GetId(), body.Language, ct);
            return result.IsSuccess ? Results.NoContent() : ErrorResults.Problem(result.Error);
        })
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400, 404);

        account.MapPut("/password", async (ChangePasswordBody body, ClaimsPrincipal user, HttpContext http, AccountService service, AccessTokenIssuer tokens, CancellationToken ct) =>
        {
            var result = await service.ChangePasswordAsync(user.GetId(), body.CurrentPassword, body.NewPassword, ct);
            if (!result.IsSuccess) return ErrorResults.Problem(result.Error);

            // Every session ended, this one included: the asking client gets a fresh one.
            var session = await service.StartSessionAsync(result.Value.Id, http.Request.Headers.UserAgent.ToString(), tokens.Lifetime, ct);
            var issued = tokens.Issue(result.Value, session);
            if (SessionCookie.IsBrowserClient(http.Request))
            {
                SessionCookie.Write(http, issued.Token, issued.ExpiresInSeconds, persistent: body.RememberMe);
                return Results.Ok(new LoginResponse(null, "Cookie", issued.ExpiresInSeconds, UserDto.From(result.Value)));
            }

            return Results.Ok(new LoginResponse(issued.Token, "Bearer", issued.ExpiresInSeconds, UserDto.From(result.Value)));
        }).Produces<LoginResponse>().Problems(400);

        account.MapPost("/email", async (ChangeEmailBody body, ClaimsPrincipal user, AccountService service, CancellationToken ct) =>
        {
            var result = await service.RequestEmailChangeAsync(user.GetId(), body.Email, body.Password, ct);
            return result.IsSuccess ? Results.NoContent() : ErrorResults.Problem(result.Error);
        }).Produces(StatusCodes.Status204NoContent).Problems(400, 409);

        account.MapPost("/email/confirm", async (ConfirmEmailBody body, ClaimsPrincipal user, AccountService service, CancellationToken ct) =>
        {
            var result = await service.ConfirmEmailChangeAsync(user.GetId(), body.Code, user.GetSessionId(), ct);
            return result.IsSuccess ? Results.Ok(new EmailDto(result.Value)) : ErrorResults.Problem(result.Error);
        }).Produces<EmailDto>().Problems(400, 409);

        account.MapGet("/export", async (ClaimsPrincipal user, HttpContext http, AccountService service, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            // A download, not a contract: the shape follows what is stored about the person.
            var data = await service.ExportAsync(user.GetId(), ct);
            var bytes = JsonSerializer.SerializeToUtf8Bytes(data, http.RequestServices.GetRequiredService<IOptions<JsonOptions>>().Value.SerializerOptions);
            return Results.File(bytes, "application/octet-stream", "jobhot-data.json");
        }).Produces<Stream>(StatusCodes.Status200OK, "application/octet-stream");

        account.MapPost("/delete", async (DeleteAccountBody body, ClaimsPrincipal user, HttpContext http, AccountService service, CancellationToken ct) =>
        {
            var result = await service.DeleteAsync(user.GetId(), body.Password, ct);
            if (!result.IsSuccess) return ErrorResults.Problem(result.Error);
            SessionCookie.Clear(http);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent).Problems(400);
    }
}

public sealed record LanguageBody(string? Language);
