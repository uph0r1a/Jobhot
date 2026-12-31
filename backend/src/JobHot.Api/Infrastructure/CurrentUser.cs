using System.Globalization;
using System.Security.Claims;
using JobHot.Application.Account;
using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Domain;
using Microsoft.Extensions.Options;

namespace JobHot.Api.Infrastructure;

public static class CurrentUser
{
    public const string IssuedAtClaim = "iat";
    public const string SessionClaim = "sid";

    /// <summary>The session this token belongs to (FEAT-06); a token without one is refused.</summary>
    public static string? GetSessionId(this ClaimsPrincipal? principal) => principal?.FindFirstValue(SessionClaim);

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
        builder.RequireRoles(roles);

    /// <summary>
    /// The same rule for a whole route group (<c>/employer</c>, <c>/admin</c>, <c>/messages</c>) or one endpoint. Besides the authorisation and the
    /// database check it records the roles as endpoint metadata, so the OpenAPI document (MIG-02) can say who may call each route.
    /// </summary>
    public static TBuilder RequireRoles<TBuilder>(this TBuilder builder, params UserRole[] roles) where TBuilder : IEndpointConventionBuilder
    {
        builder.RequireAuthorization();
        builder.WithMetadata(new RequiredRolesMetadata(roles));
        builder.AddEndpointFilter(new RequireRoleFilter(roles));
        return builder;
    }
}

/// <summary>Endpoint metadata: the roles <see cref="CurrentUser.RequireRoles{TBuilder}"/> lets through (empty = any signed-in role). Read by <see cref="OpenApiDocument"/>.</summary>
public sealed record RequiredRolesMetadata(IReadOnlyList<UserRole> Roles);

public sealed class RequireRoleFilter(UserRole[] roles) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var http = context.HttpContext;
        if (!http.User.TryGetId(out var id)) return ErrorResults.Problem(new Error(ErrorKind.Unauthorized, "auth.unauthenticated", "Bạn cần đăng nhập để thực hiện thao tác này."));

        var result = await http.RequestServices.GetRequiredService<AccountAccessService>().AuthorizeAsync(id, roles, http.User.GetIssuedAt(), http.RequestAborted);
        if (!result.IsSuccess) return ErrorResults.Problem(result.Error);

        var live = await http.RequestServices.GetRequiredService<AccountService>().IsSessionLiveAsync(id, http.User.GetSessionId(), http.RequestAborted);
        if (!live) return ErrorResults.Problem(new Error(ErrorKind.Unauthorized, "auth.session_revoked", "Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại."));

        // FEAT-18: administration needs two-step sign-in. The account's own routes (any role) stay open, so it can be set up.
        if (result.Value.Role == UserRole.Admin && roles.Contains(UserRole.Admin)
            && http.RequestServices.GetRequiredService<IOptions<AuthOptions>>().Value.RequireAdminTwoFactor
            && !await http.RequestServices.GetRequiredService<TwoFactorService>().IsEnabledAsync(id, http.RequestAborted))
            return ErrorResults.Problem(new Error(ErrorKind.Forbidden, "auth.two_factor_setup_required", "Hãy bật xác thực 2 bước để dùng trang quản trị."));

        return await next(context);
    }
}
