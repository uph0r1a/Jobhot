using System.Security.Claims;
using JobHot.Api.Infrastructure;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Endpoints;

internal static class MessageEndpoints
{
    internal record Compose(string? Body);

    // Stable codes for the client to translate (API-01); a conversation that is not yours answers the same as one that does not exist.
    private static readonly Error ConversationNotFound = new(ErrorKind.NotFound, "message.not_found", "Không tìm thấy cuộc trò chuyện.");
    private static readonly Error MessageInvalid = new(ErrorKind.Validation, "message.invalid", "Tin nhắn phải có từ 1 đến 2000 ký tự.");

    private static readonly Error ConversationClosed = new(ErrorKind.Conflict, "message.posting_removed", "Tin tuyển dụng đã bị gỡ nên không thể gửi thêm tin nhắn.");

    internal static void MapMessages(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/messages");
        group.RequireRoles(UserRole.User, UserRole.Employer);
        group.AddEndpointFilter(async (context, next) =>
        {
            context.HttpContext.Response.Headers.CacheControl = "private, no-store";
            return await next(context);
        });
        group.MapGet("", async (int? page, int? pageSize, ClaimsPrincipal user, [FromServices] IMessageRepository inbox, CancellationToken ct) =>
        {
            var currentPage = Paging.Page(page);
            var size = Math.Clamp(pageSize ?? 50, 1, Paging.MaxPageSize);
            var result = await inbox.ListPageAsync(user.GetId(), currentPage, size, ct);
            return Results.Ok(new PagedDto<Conversation>(result.Items, currentPage, size, result.Total));
        })
            .Produces<PagedDto<Conversation>>()
            .Problems(400);
        group.MapGet("/{id:int}", async (int id, int? before, ClaimsPrincipal user, [FromServices] IMessageRepository inbox, CancellationToken ct) =>
        {
            var messages = await inbox.HistoryAsync(user.GetId(), id, before, ct);
            return messages == null ? ErrorResults.Problem(ConversationNotFound) : Results.Ok(messages);
        })
            .Produces<List<ChatMessage>>()
            .Problems(400, 404);
        group.MapPost("/{id:int}", async (int id, Compose input, ClaimsPrincipal user, [FromServices] IMessageRepository inbox, CancellationToken ct) =>
        {
            if (input.Body?.Trim() is not { Length: > 0 and <= 2000 } body) return ErrorResults.Problem(MessageInvalid);
            return await inbox.SendAsync(user.GetId(), id, body, ct) switch
            {
                SendOutcome.Sent => Results.NoContent(),
                SendOutcome.Closed => ErrorResults.Problem(ConversationClosed),
                _ => ErrorResults.Problem(ConversationNotFound),
            };
        }).WithMetadata(new RequestSizeLimitAttribute(32768))
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400, 404, 409)
            .RequiresConsent();
        group.MapPost("/{id:int}/read/{through:int}", async (int id, int through, ClaimsPrincipal user, [FromServices] IMessageRepository inbox, CancellationToken ct) =>
            await inbox.ReadAsync(user.GetId(), id, through, ct) ? Results.NoContent() : ErrorResults.Problem(ConversationNotFound))
            .Produces(StatusCodes.Status204NoContent)
            .Problems(404);
    }
}
