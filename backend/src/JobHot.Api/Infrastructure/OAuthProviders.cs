using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using JobHot.Application.Auth;
using Microsoft.AspNetCore.WebUtilities;

namespace JobHot.Api.Infrastructure;

/// <summary>
/// NEW-231: Facebook and Zalo. Neither gives an e-mail we can trust, so the identity is the provider's user id only:
/// an account is linked while signed in, never matched by address.
/// </summary>
public sealed class OAuthProvider(string name, string? clientId, string? secret, string? tokenEndpoint, string? profileEndpoint) : IDisposable
{
    private readonly HttpClient _http = new(new SocketsHttpHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(10), MaxResponseContentBufferSize = 64 * 1024 };

    public string Name => name;
    public bool Enabled => !string.IsNullOrWhiteSpace(clientId) && !string.IsNullOrWhiteSpace(secret);

    public string RedirectTo(SignInAttempt attempt, string redirectUri)
    {
        var query = new Dictionary<string, string?>
        {
            [name == "zalo" ? "app_id" : "client_id"] = clientId,
            ["redirect_uri"] = redirectUri,
            ["state"] = attempt.State,
        };
        if (name == "zalo") query["code_challenge"] = Base64Url.EncodeToString(SHA256.HashData(Encoding.ASCII.GetBytes(attempt.Verifier)));
        else query["scope"] = "public_profile";
        return QueryHelpers.AddQueryString(name == "zalo" ? "https://oauth.zaloapp.com/v4/permission" : "https://www.facebook.com/dialog/oauth", query);
    }

    public async Task<ExternalIdentity?> ExchangeAsync(string code, SignInAttempt attempt, string redirectUri, CancellationToken ct)
    {
        try
        {
            var zalo = name == "zalo";
            using var request = new HttpRequestMessage(HttpMethod.Post, tokenEndpoint ?? (zalo ? "https://oauth.zaloapp.com/v4/access_token" : "https://graph.facebook.com/oauth/access_token"))
            {
                Content = new FormUrlEncodedContent(zalo
                    ? new Dictionary<string, string> { ["app_id"] = clientId!, ["grant_type"] = "authorization_code", ["code"] = code, ["code_verifier"] = attempt.Verifier }
                    : new Dictionary<string, string> { ["client_id"] = clientId!, ["client_secret"] = secret!, ["code"] = code, ["redirect_uri"] = redirectUri }),
            };
            if (zalo) request.Headers.Add("secret_key", secret);
            if (await ReadAsync(request, ct) is not { } tokens) return null;
            var token = tokens.GetProperty("access_token").GetString()!;

            var proof = zalo ? null : Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret!), Encoding.UTF8.GetBytes(token)));
            using var me = new HttpRequestMessage(HttpMethod.Get, (profileEndpoint ?? (zalo ? "https://graph.zalo.me/v2.0/me" : "https://graph.facebook.com/me"))
                + "?fields=id,name" + (proof is null ? string.Empty : "&appsecret_proof=" + proof));
            if (zalo) me.Headers.Add("access_token", token);
            else me.Headers.Authorization = new("Bearer", token);
            if (await ReadAsync(me, ct) is not { } profile || profile.GetProperty("id").GetString() is not { Length: > 0 } subject) return null;
            return new ExternalIdentity(name, subject, string.Empty, false, profile.TryGetProperty("name", out var n) ? n.GetString() : null);
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or KeyNotFoundException or InvalidOperationException or FormatException
                                          || (exception is TaskCanceledException && !ct.IsCancellationRequested))
        {
            return null;
        }
    }

    private async Task<JsonElement?> ReadAsync(HttpRequestMessage request, CancellationToken ct)
    {
        using var response = await _http.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode) return null;
        using var body = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(ct));
        return body.RootElement.Clone();
    }

    public void Dispose() => _http.Dispose();
}

public sealed class OAuthProviders(IConfiguration configuration) : IDisposable
{
    private readonly OAuthProvider[] _all =
    [
        new("facebook", configuration["Auth:External:Facebook:ClientId"], configuration["Auth:External:Facebook:ClientSecret"],
            configuration["Auth:External:Facebook:TokenEndpoint"], configuration["Auth:External:Facebook:ProfileEndpoint"]),
        new("zalo", configuration["Auth:External:Zalo:ClientId"], configuration["Auth:External:Zalo:ClientSecret"],
            configuration["Auth:External:Zalo:TokenEndpoint"], configuration["Auth:External:Zalo:ProfileEndpoint"]),
    ];

    public OAuthProvider? Find(string name) => _all.FirstOrDefault(p => p.Name == name && p.Enabled);

    public void Dispose()
    {
        foreach (var provider in _all) provider.Dispose();
    }
}
