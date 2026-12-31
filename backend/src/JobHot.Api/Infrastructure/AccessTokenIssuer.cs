using System.Globalization;
using System.Security.Claims;
using JobHot.Application.Auth;
using JobHot.Domain;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.Extensions.Options;

namespace JobHot.Api.Infrastructure;

/// <summary>
/// Issues the same signed + encrypted bearer ticket that <c>AddBearerToken()</c> validates (ASP.NET Core Data Protection),
/// so there is no hand-rolled token format and no secret in source code (SEC-01, SEC-03, SEC-17).
/// </summary>
public sealed class AccessTokenIssuer(IOptionsMonitor<BearerTokenOptions> bearerOptions, IOptions<AuthOptions> authOptions, TimeProvider clock)
{
    public TimeSpan Lifetime => TimeSpan.FromMinutes(authOptions.Value.AccessTokenMinutes);

    /// <summary>FEAT-12: the same claims (issue time included) with a new expiry.</summary>
    public IssuedToken Renew(ClaimsPrincipal user)
    {
        var scheme = BearerTokenDefaults.AuthenticationScheme;
        var now = clock.GetUtcNow();
        var properties = new AuthenticationProperties { IssuedUtc = now, ExpiresUtc = now + Lifetime };
        var ticket = new AuthenticationTicket(new ClaimsPrincipal(new ClaimsIdentity(user.Claims, scheme)), properties, scheme);
        return new IssuedToken(bearerOptions.Get(scheme).BearerTokenProtector.Protect(ticket), (int)Lifetime.TotalSeconds);
    }

    public IssuedToken Issue(AuthenticatedUser user, string sessionId)
    {
        var scheme = BearerTokenDefaults.AuthenticationScheme;
        var now = clock.GetUtcNow();
        var lifetime = Lifetime;

        var identity = new ClaimsIdentity(
            [
                new Claim(ClaimTypes.NameIdentifier, user.Id.ToString(CultureInfo.InvariantCulture)),
                // NEW-18: only who it is. Name, e-mail and role can change while the token lives, so they are read from the database.
                new Claim(CurrentUser.SessionClaim, sessionId),
                // Issue time in whole seconds: a token older than the account's last password change is refused (SEC-16).
                new Claim(CurrentUser.IssuedAtClaim, now.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture), ClaimValueTypes.Integer64),
            ],
            scheme);

        var properties = new AuthenticationProperties { IssuedUtc = now, ExpiresUtc = now + lifetime };
        var ticket = new AuthenticationTicket(new ClaimsPrincipal(identity), properties, scheme);
        var token = bearerOptions.Get(scheme).BearerTokenProtector.Protect(ticket);

        return new IssuedToken(token, (int)lifetime.TotalSeconds);
    }
}

public sealed record IssuedToken(string Token, int ExpiresInSeconds);
