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
    public IssuedToken Issue(AuthenticatedUser user)
    {
        var scheme = BearerTokenDefaults.AuthenticationScheme;
        var now = clock.GetUtcNow();
        var lifetime = TimeSpan.FromMinutes(authOptions.Value.AccessTokenMinutes);

        var identity = new ClaimsIdentity(
            [
                new Claim(ClaimTypes.NameIdentifier, user.Id.ToString(CultureInfo.InvariantCulture)),
                new Claim(ClaimTypes.Email, user.Email),
                new Claim(ClaimTypes.Name, user.Name),
                new Claim(ClaimTypes.Role, user.Role.ToDb()),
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
