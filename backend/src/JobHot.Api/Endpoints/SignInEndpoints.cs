using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using JobHot.Api.Infrastructure;
using JobHot.Application.Account;
using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Domain;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace JobHot.Api.Endpoints;

/// <summary>FEAT-18: sign-in with Google, and two-step sign-in.</summary>
internal static class SignInEndpoints
{
    internal record SecondStepBody(string? Code);

    internal record TwoFactorStatusDto(bool Enabled, bool Required, int RecoveryCodesLeft);

    internal record TwoFactorSetupBody(string? Password);

    internal record TwoFactorSetupDto(string Secret, string Uri);

    internal record TwoFactorEnableBody(string? Code);

    internal record RecoveryCodesDto(IReadOnlyList<string> RecoveryCodes);

    internal record TwoFactorDisableBody(string? Password, string? Code);

    private sealed record Pending(int UserId, long Expires);

    private sealed record NewPerson(string Provider, string Subject, string? Name, string State, long Expires);

    private sealed record SignUpLink(string State, string Email, long Expires);

    internal record SignUpEmailBody(string? Email);

    internal record SignUpConfirmBody(string? Token);

    private sealed record Linking(int UserId, string State);

    internal record LinkedProvidersDto(IReadOnlyList<string> Providers);

    private const string AttemptCookie = "jobhot_oauth";
    private const string PendingCookie = "jobhot_2fa";
    private const string LinkCookie = "jobhot_link";
    private const string NewCookie = "jobhot_new";

    internal static void MapSignIn(this RouteGroupBuilder api)
    {
        MapLinks(api);
        var auth = api.MapGroup("/auth/external");

        // Full-page navigations, not API calls: they answer with redirects back to the site, and are left out of the API description.
        auth.MapGet("/{provider}", (string provider, GoogleSignIn google, IDataProtectionProvider protection, IConfiguration configuration, HttpContext http, TimeProvider clock, OAuthProviders others, bool? link) =>
        {
            var other = others.Find(provider);
            if ((provider == "google" ? !google.Enabled : other is null) || Site(configuration) is not { } site) return NotAvailable();

            var attempt = SignInAttempt.New(clock);
            Keep(http, AttemptCookie, protection, attempt, TimeSpan.FromMinutes(10));
            if (link != true) Forget(http, LinkCookie);
            else if (http.User.TryGetId(out var id)) Keep(http, LinkCookie, protection, new Linking(id, attempt.State), TimeSpan.FromMinutes(10));
            else return Results.Redirect($"{site}/login");
            return Results.Redirect(other?.RedirectTo(attempt, Callback(site, provider)) ?? google.RedirectTo(attempt, Callback(site, provider)));
        }).ExcludeFromDescription();

        auth.MapGet("/{provider}/callback", async (string provider, string? code, string? state, GoogleSignIn google, IDataProtectionProvider protection, IConfiguration configuration,
            HttpContext http, ExternalSignInService service, TwoFactorService twoFactor, AccountService accounts, AccessTokenIssuer tokens, TimeProvider clock, OAuthProviders others, CancellationToken ct) =>
        {
            var other = others.Find(provider);
            if ((provider == "google" ? !google.Enabled : other is null) || Site(configuration) is not { } site) return NotAvailable();

            var attempt = Read<SignInAttempt>(http, AttemptCookie, protection);
            Forget(http, AttemptCookie);
            IResult Back(string query) => Results.Redirect($"{site}/login?{query}");

            // The state ties the callback to the browser that started it (login CSRF).
            if (attempt is null || attempt.Expires < clock.GetUtcNow().ToUnixTimeSeconds() || state is null
                || !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(state), Encoding.UTF8.GetBytes(attempt.State)))
                return Back("external_error=expired");
            if (string.IsNullOrEmpty(code) || code.Length > 2000) return Back("external_error=cancelled");
            var identity = other is null
                ? await google.ExchangeAsync(code, attempt, Callback(site, provider), ct)
                : await other.ExchangeAsync(code, attempt, Callback(site, provider), ct);
            if (identity is null) return Back("external_error=failed");

            var linking = Read<Linking>(http, LinkCookie, protection);
            Forget(http, LinkCookie);
            if (linking is not null && linking.State == attempt.State)
            {
                var error = await service.LinkAsync(linking.UserId, identity, ct);
                return Results.Redirect($"{site}/settings?link={Uri.EscapeDataString(error?.Code ?? "ok")}");
            }

            var result = await service.SignInAsync(identity, ct);
            if (!result.IsSuccess && result.Error.Code == "external.not_linked")
            {
                var person = new NewPerson(identity.Provider, identity.Subject, identity.Name, attempt.State, clock.GetUtcNow().AddMinutes(30).ToUnixTimeSeconds());
                Keep(http, NewCookie, protection, person, TimeSpan.FromMinutes(30));
                return Back("external=email");
            }
            if (!result.IsSuccess) return Back($"external_error={Uri.EscapeDataString(result.Error.Code)}");

            var user = result.Value.User;
            if (await twoFactor.IsEnabledAsync(user.Id, ct))
            {
                Keep(http, PendingCookie, protection, new Pending(user.Id, clock.GetUtcNow().AddMinutes(5).ToUnixTimeSeconds()), TimeSpan.FromMinutes(5));
                return Back("external=2fa");
            }

            var session = await accounts.StartSessionAsync(user.Id, http.Request.Headers.UserAgent.ToString(), tokens.Lifetime, ct);
            var issued = tokens.Issue(user, session);
            SessionCookie.Write(http, issued.Token, issued.ExpiresInSeconds, persistent: false);
            return Back(result.Value.PasswordRemoved ? "external=linked" : "external=ok");
        }).ExcludeFromDescription();

        // The second step of a Google sign-in: the first is remembered in an encrypted HttpOnly cookie.
        api.MapPost("/auth/external-2fa", async ([FromBody] SecondStepBody body, HttpContext http, IDataProtectionProvider protection, AuthService authService, TwoFactorService twoFactor,
            AccountService accounts, AccessTokenIssuer tokens, TimeProvider clock, CancellationToken ct) =>
        {
            var pending = Read<Pending>(http, PendingCookie, protection);
            if (!SessionCookie.IsBrowserClient(http.Request) || pending is null || pending.Expires < clock.GetUtcNow().ToUnixTimeSeconds())
                return ErrorResults.Problem(new Error(ErrorKind.Unauthorized, "auth.session_invalid", "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."));

            var user = await authService.GetCurrentAsync(pending.UserId, ct);
            if (!user.IsSuccess) return ErrorResults.Problem(user.Error);
            if (await twoFactor.CheckAsync(pending.UserId, body.Code, ct) is { } error) return ErrorResults.Problem(error);

            Forget(http, PendingCookie);
            var session = await accounts.StartSessionAsync(pending.UserId, http.Request.Headers.UserAgent.ToString(), tokens.Lifetime, ct);
            var issued = tokens.Issue(user.Value, session);
            SessionCookie.Write(http, issued.Token, issued.ExpiresInSeconds, persistent: false);
            return Results.Ok(new LoginResponse(null, "Cookie", issued.ExpiresInSeconds, UserDto.From(user.Value)));
        })
            .Produces<LoginResponse>()
            .Problems(401, 403);

        // NEW-231: a new Facebook or Zalo person gives an address, and the account exists only after its link is opened in the same browser
        // (otherwise someone could make an account under another person's address and keep the way in).
        api.MapPost("/auth/external-signup", async ([FromBody] SignUpEmailBody body, HttpContext http, IDataProtectionProvider protection, IConfiguration configuration,
            JobHot.Application.Abstractions.IEmailSender email, TimeProvider clock, CancellationToken ct) =>
        {
            var person = Read<NewPerson>(http, NewCookie, protection);
            if (!SessionCookie.IsBrowserClient(http.Request) || person is null || person.Expires < clock.GetUtcNow().ToUnixTimeSeconds() || Site(configuration) is not { } site)
                return ErrorResults.Problem(Expired());
            var address = Input.Clean(body.Email);
            if (!Input.IsValidEmail(address)) return ErrorResults.Problem(new Error(ErrorKind.Validation, "auth.invalid_email", "Email không hợp lệ."));
            var token = Protector(protection, NewCookie + ".link").Protect(JsonSerializer.Serialize(new SignUpLink(person.State, address, person.Expires)));
            await email.SendExternalSignUpAsync(address, $"{site}/login?external=confirm&token={Uri.EscapeDataString(token)}", ct);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent).Problems(400, 401);

        api.MapPost("/auth/external-signup/confirm", async ([FromBody] SignUpConfirmBody body, HttpContext http, IDataProtectionProvider protection, ExternalSignInService service,
            AccountService accounts, AccessTokenIssuer tokens, TimeProvider clock, CancellationToken ct) =>
        {
            var person = Read<NewPerson>(http, NewCookie, protection);
            SignUpLink? link = null;
            try
            {
                link = JsonSerializer.Deserialize<SignUpLink>(Protector(protection, NewCookie + ".link").Unprotect(body.Token ?? string.Empty));
            }
            catch (Exception exception) when (exception is CryptographicException or JsonException or FormatException) { }

            if (!SessionCookie.IsBrowserClient(http.Request) || person is null || link is null || link.State != person.State || link.Expires < clock.GetUtcNow().ToUnixTimeSeconds())
                return ErrorResults.Problem(Expired());

            var created = await service.RegisterAsync(person.Provider, person.Subject, person.Name, link.Email, ct);
            if (!created.IsSuccess) return ErrorResults.Problem(created.Error);
            Forget(http, NewCookie);
            var session = await accounts.StartSessionAsync(created.Value.Id, http.Request.Headers.UserAgent.ToString(), tokens.Lifetime, ct);
            var issued = tokens.Issue(created.Value, session);
            SessionCookie.Write(http, issued.Token, issued.ExpiresInSeconds, persistent: false);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent).Problems(401, 403);

        var account = api.MapGroup("/me/account/2fa");
        account.RequireRoles();

        account.MapGet("", async (ClaimsPrincipal user, TwoFactorService service, IOptions<AuthOptions> options, AuthService authService, CancellationToken ct) =>
        {
            var status = await service.StatusAsync(user.GetId(), ct);
            var current = await authService.GetCurrentAsync(user.GetId(), ct);
            var required = options.Value.RequireAdminTwoFactor && current.IsSuccess && current.Value.Role == UserRole.Admin;
            return TypedResults.Ok(new TwoFactorStatusDto(status.Enabled, required, status.RecoveryCodesLeft));
        });

        account.MapPost("/setup", async (TwoFactorSetupBody body, ClaimsPrincipal user, TwoFactorService service, CancellationToken ct) =>
        {
            var result = await service.SetupAsync(user.GetId(), body.Password, ct);
            return result.IsSuccess ? Results.Ok(new TwoFactorSetupDto(result.Value.Secret, result.Value.Uri)) : ErrorResults.Problem(result.Error);
        }).Produces<TwoFactorSetupDto>().Problems(400, 409);

        account.MapPost("/enable", async (TwoFactorEnableBody body, ClaimsPrincipal user, TwoFactorService service, AccountService accounts, CancellationToken ct) =>
        {
            var result = await service.EnableAsync(user.GetId(), body.Code, ct);
            if (!result.IsSuccess) return ErrorResults.Problem(result.Error);
            // Sessions opened without a second step end; this one has just proved it.
            await accounts.EndOtherSessionsAsync(user.GetId(), user.GetSessionId(), ct);
            return Results.Ok(new RecoveryCodesDto(result.Value));
        }).Produces<RecoveryCodesDto>().Problems(400, 409);

        account.MapPost("/disable", async (TwoFactorDisableBody body, ClaimsPrincipal user, TwoFactorService service, IOptions<AuthOptions> options, AuthService authService, CancellationToken ct) =>
        {
            var current = await authService.GetCurrentAsync(user.GetId(), ct);
            if (options.Value.RequireAdminTwoFactor && current.IsSuccess && current.Value.Role == UserRole.Admin)
                return ErrorResults.Problem(new Error(ErrorKind.Forbidden, "account.two_factor_mandatory", "Tài khoản quản trị bắt buộc dùng xác thực 2 bước."));
            return await service.DisableAsync(user.GetId(), body.Password, body.Code, ct) is { } error ? ErrorResults.Problem(error) : Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent).Problems(400, 403);
    }

    private static Error Expired() => new(ErrorKind.Unauthorized, "auth.session_invalid", "Phiên đăng ký đã hết hạn. Hãy bấm lại nút đăng nhập và dùng cùng trình duyệt.");

    private static void MapLinks(RouteGroupBuilder api)
    {
        var account = api.MapGroup("/me/account/external");
        account.RequireRoles();

        account.MapGet("", async (ClaimsPrincipal user, ExternalSignInService service, CancellationToken ct) =>
            TypedResults.Ok(new LinkedProvidersDto(await service.ProvidersAsync(user.GetId(), ct))));

        account.MapDelete("/{provider}", async (string provider, ClaimsPrincipal user, ExternalSignInService service, CancellationToken ct) =>
        {
            await service.UnlinkAsync(user.GetId(), provider, ct);
            return Results.NoContent();
        }).Produces(StatusCodes.Status204NoContent);
    }

    private static IResult NotAvailable() => ErrorResults.Problem(new Error(ErrorKind.NotFound, "external.unavailable", "Cách đăng nhập này không được bật."));

    private static string? Site(IConfiguration configuration) => configuration["Email:Smtp:SiteUrl"] is { Length: > 0 } url ? url.TrimEnd('/') : null;

    private static string Callback(string site, string provider) => site + "/api/v1/auth/external/" + provider + "/callback";

    private static IDataProtector Protector(IDataProtectionProvider provider, string name) => provider.CreateProtector("JobHot." + name + ".v1");

    // Lax: the callback is a top-level navigation arriving from another site, and must carry the cookie.
    private static CookieOptions Cookie(HttpContext http) => new() { HttpOnly = true, Secure = http.Request.IsHttps, SameSite = SameSiteMode.Lax, Path = "/", IsEssential = true };

    private static void Keep<T>(HttpContext http, string name, IDataProtectionProvider protection, T value, TimeSpan life)
    {
        var options = Cookie(http);
        options.MaxAge = life;
        http.Response.Cookies.Append(name, Protector(protection, name).Protect(JsonSerializer.Serialize(value)), options);
    }

    private static T? Read<T>(HttpContext http, string name, IDataProtectionProvider protection) where T : class
    {
        if (http.Request.Cookies[name] is not { Length: > 0 } text) return null;
        try
        {
            return JsonSerializer.Deserialize<T>(Protector(protection, name).Unprotect(text));
        }
        catch (Exception exception) when (exception is CryptographicException or JsonException)
        {
            return null;
        }
    }

    private static void Forget(HttpContext http, string name) => http.Response.Cookies.Delete(name, Cookie(http));
}
