using System.Globalization;
using System.Security.Claims;
using JobHot.Application.Auth;
using JobHot.Domain;

namespace JobHot.Api.Infrastructure;

public static class CurrentUser
{
    public const string IssuedAtClaim = "iat";

    /// <summary>When the presented token was issued; <c>null</c> for a token without the claim (issued before SEC-16 shipped).</summary>
    public static DateTimeOffset? GetIssuedAt(this ClaimsPrincipal? principal) =>
        long.TryParse(principal?.FindFirstValue(IssuedAtClaim), NumberStyles.None, CultureInfo.InvariantCulture, out var seconds) ? DateTimeOffset.FromUnixTimeSeconds(seconds) : null;

    public static bool TryGetId(this ClaimsPrincipal? principal, out int id)
    {
        id = 0;
        return int.TryParse(principal?.FindFirstValue(ClaimTypes.NameIdentifier), NumberStyles.None, CultureInfo.InvariantCulture, out id) && id > 0;
    }

    /// <summary>Only call after <see cref="RequireRoleFilter"/> has run.</summary>
    public static int GetId(this ClaimsPrincipal principal) =>
        principal.TryGetId(out var id) ? id : throw new InvalidOperationException("Request is not authenticated.");

    /// <summary>
    /// Authenticated + authorised against the database: the account must still exist and be active, and its CURRENT role
    /// must be one of <paramref name="roles"/> (empty = any role). Replaces trusting claims inside a token (SEC-09, SEC-10).
    /// </summary>
    public static RouteHandlerBuilder RequireRole(this RouteHandlerBuilder builder, params UserRole[] roles) =>
        builder.RequireAuthorization().AddEndpointFilter(new RequireRoleFilter(roles));
}

public sealed class RequireRoleFilter(UserRole[] roles) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var http = context.HttpContext;
        if (!http.User.TryGetId(out var id)) return Results.Unauthorized();

        var result = await http.RequestServices.GetRequiredService<AccountAccessService>().AuthorizeAsync(id, roles, http.User.GetIssuedAt(), http.RequestAborted);
        return result.IsSuccess ? await next(context) : ErrorResults.Problem(result.Error);
    }
}
