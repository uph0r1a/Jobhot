using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using JobHot.Application.Auth;

namespace JobHot.Api.Infrastructure;

public sealed class GoogleOptions
{
    public const string Section = "Auth:External:Google";
    public const string Authorization = "https://accounts.google.com/o/oauth2/v2/auth";
    public const string Token = "https://oauth2.googleapis.com/token";

    public string? ClientId { get; set; }
    public string? ClientSecret { get; set; }
    /// <summary>Only for tests against a stand-in; refused in Production.</summary>
    public string? AuthorizationEndpoint { get; set; }
    public string? TokenEndpoint { get; set; }

    public bool Enabled => !string.IsNullOrWhiteSpace(ClientId) && !string.IsNullOrWhiteSpace(ClientSecret);
}

/// <summary>The secrets of one sign-in attempt, kept in an encrypted cookie between the redirect and the callback.</summary>
public sealed record SignInAttempt(string State, string Verifier, string Nonce, long Expires)
{
    public static SignInAttempt New(TimeProvider clock) => new(Random(), Random(), Random(), clock.GetUtcNow().AddMinutes(10).ToUnixTimeSeconds());

    private static string Random() => Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
}

/// <summary>OpenID Connect authorization-code flow with state, nonce and PKCE.</summary>
public sealed class GoogleSignIn(GoogleOptions options, TimeProvider clock) : IDisposable
{
    private readonly HttpClient _http = new(new SocketsHttpHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(10), MaxResponseContentBufferSize = 64 * 1024 };

    public bool Enabled => options.Enabled;

    public string RedirectTo(SignInAttempt attempt, string redirectUri)
    {
        var query = new Dictionary<string, string?>
        {
            ["client_id"] = options.ClientId,
            ["redirect_uri"] = redirectUri,
            ["response_type"] = "code",
            ["scope"] = "openid email profile",
            ["state"] = attempt.State,
            ["nonce"] = attempt.Nonce,
            ["code_challenge"] = Base64Url.EncodeToString(SHA256.HashData(Encoding.ASCII.GetBytes(attempt.Verifier))),
            ["code_challenge_method"] = "S256",
        };
        return Microsoft.AspNetCore.WebUtilities.QueryHelpers.AddQueryString(options.AuthorizationEndpoint ?? GoogleOptions.Authorization, query);
    }

    /// <summary>
    /// Trades the code for an ID token. The token arrives straight from Google's token endpoint over TLS, in answer to our client secret,
    /// so its issuer, audience, expiry and nonce are checked and its signature need not be (OpenID Connect Core 3.1.3.7).
    /// Null when anything is wrong.
    /// </summary>
    public async Task<ExternalIdentity?> ExchangeAsync(string code, SignInAttempt attempt, string redirectUri, CancellationToken ct)
    {
        try
        {
            using var response = await _http.PostAsync(options.TokenEndpoint ?? GoogleOptions.Token, new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "authorization_code",
                ["code"] = code,
                ["client_id"] = options.ClientId!,
                ["client_secret"] = options.ClientSecret!,
                ["redirect_uri"] = redirectUri,
                ["code_verifier"] = attempt.Verifier,
            }), ct);
            if (!response.IsSuccessStatusCode) return null;

            using var body = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(ct));
            var parts = body.RootElement.GetProperty("id_token").GetString()!.Split('.');
            if (parts.Length != 3) return null;
            using var claims = JsonDocument.Parse(Base64Url.DecodeFromChars(parts[1]));
            var c = claims.RootElement;

            string? Text(string name) => c.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

            var valid = Text("iss") is "https://accounts.google.com" or "accounts.google.com"
                && Text("aud") == options.ClientId
                && Text("nonce") == attempt.Nonce
                && c.GetProperty("exp").GetInt64() > clock.GetUtcNow().ToUnixTimeSeconds();
            if (!valid || Text("sub") is not { } subject || Text("email") is not { } email) return null;

            var verified = c.TryGetProperty("email_verified", out var flag) && flag.ValueKind == JsonValueKind.True;
            return new ExternalIdentity("google", subject, email, verified, Text("name"));
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or KeyNotFoundException or FormatException or InvalidOperationException
                                          || (exception is TaskCanceledException && !ct.IsCancellationRequested))
        {
            return null;
        }
    }

    public void Dispose() => _http.Dispose();
}
