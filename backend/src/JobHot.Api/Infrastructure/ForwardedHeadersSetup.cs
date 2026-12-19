using System.Net;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.HttpOverrides;
using IPNetwork = System.Net.IPNetwork; // .NET 10 has two (the old one in HttpOverrides is obsolete); KnownIPNetworks takes this one

namespace JobHot.Api.Infrastructure;

/// <summary>
/// Settings under <c>ForwardedHeaders:</c> (environment variables <c>ForwardedHeaders__Enabled</c>, ...). Rate limits (SEC-06, NEW-23) are
/// per client address, so behind any reverse proxy the real address has to come from <c>X-Forwarded-For</c>, and that header may only be
/// believed when it was set by something we trust. Two ways to say who is trusted:
/// <list type="bullet">
/// <item><b>By address</b> (NEW-133): <see cref="KnownProxies"/> / <see cref="KnownNetworks"/>, for a proxy with a stable address such as Caddy in a
/// Docker network. Setting either list REPLACES ASP.NET's loopback-only default, so list loopback too when the proxy runs on the same host.</item>
/// <item><b>By secret</b> (NEW-135): <see cref="OriginSecret"/>, for a proxy whose addresses are not a fixed list (the Vercel <c>/api</c> proxy, VER-03).
/// The proxy adds <c>x-origin-secret</c>; only a request that carries the right value has its forwarded headers honoured, from whatever address it comes.</item>
/// </list>
/// </summary>
public sealed class ForwardedHeadersSettings
{
    public const string Section = "ForwardedHeaders";

    /// <summary>Off by default: with no proxy in front, the TCP peer already is the client.</summary>
    public bool Enabled { get; init; }

    /// <summary>Addresses of trusted proxies, e.g. <c>10.0.0.5</c>. Replaces the loopback default when set.</summary>
    public string[] KnownProxies { get; init; } = [];

    /// <summary>Trusted proxy networks in CIDR form, e.g. <c>172.16.0.0/12</c>. Replaces the loopback default when set.</summary>
    public string[] KnownNetworks { get; init; } = [];

    /// <summary>
    /// How many entries of <c>X-Forwarded-For</c> to consume, counted from the right (one per trusted hop). One proxy that sets the header:
    /// 1. A proxy that APPENDS to a header another proxy already set (Vercel, then Caddy): 2. With address lists, ASP.NET steps past a hop only if that hop is
    /// trusted too, so every proxy in the chain must be listed; with <see cref="OriginSecret"/> no address is checked and the limit alone decides.
    /// </summary>
    public int ForwardLimit { get; init; } = 1;

    /// <summary>Shared secret the proxy sends in <c>x-origin-secret</c>. 32+ characters. Takes the place of the address lists.</summary>
    public string OriginSecret { get; init; } = string.Empty;

    /// <summary>
    /// When true (needs <see cref="OriginSecret"/>) every request without the right secret is refused with 403, so the API can only be reached through the
    /// proxy. <c>/health/*</c> stays open for the platform's probes.
    /// </summary>
    public bool RequireOriginSecret { get; init; }
}

public static class ForwardedHeadersSetup
{
    public const string OriginSecretHeader = "x-origin-secret";
    public const int MinSecretLength = 32;
    private const int MaxForwardLimit = 10;

    public static ForwardedHeadersSettings Load(IConfiguration configuration)
    {
        var settings = configuration.GetSection(ForwardedHeadersSettings.Section).Get<ForwardedHeadersSettings>() ?? new ForwardedHeadersSettings();
        EnsureValid(settings);
        return settings;
    }

    /// <summary>Everything that is wrong with the settings, in words an operator can act on (empty when they are fine).</summary>
    public static IReadOnlyList<string> Problems(ForwardedHeadersSettings settings)
    {
        var problems = new List<string>();

        if (settings.ForwardLimit is < 1 or > MaxForwardLimit)
            problems.Add($"ForwardedHeaders:ForwardLimit must be between 1 and {MaxForwardLimit} (it is {settings.ForwardLimit}).");

        for (var i = 0; i < settings.KnownProxies.Length; i++)
        {
            if (!IPAddress.TryParse(settings.KnownProxies[i], out _))
                problems.Add($"ForwardedHeaders:KnownProxies:{i} \"{settings.KnownProxies[i]}\" is not an IP address.");
        }

        for (var i = 0; i < settings.KnownNetworks.Length; i++)
        {
            if (!IPNetwork.TryParse(settings.KnownNetworks[i], out _))
                problems.Add($"ForwardedHeaders:KnownNetworks:{i} \"{settings.KnownNetworks[i]}\" is not a network in CIDR form (for example 172.16.0.0/12).");
        }

        var hasSecret = settings.OriginSecret.Length > 0;
        if (hasSecret && settings.OriginSecret.Length < MinSecretLength)
            problems.Add($"ForwardedHeaders:OriginSecret is too short ({settings.OriginSecret.Length} characters; use {MinSecretLength}+ random ones, for example `openssl rand -hex 32`).");
        if (settings.RequireOriginSecret && !hasSecret)
            problems.Add("ForwardedHeaders:RequireOriginSecret is true but ForwardedHeaders:OriginSecret is empty.");
        if (hasSecret && (settings.KnownProxies.Length > 0 || settings.KnownNetworks.Length > 0))
            problems.Add("ForwardedHeaders:OriginSecret and KnownProxies/KnownNetworks are alternatives: with a secret the sender's address is not checked, so the address lists would be ignored. Remove one.");
        if (!settings.Enabled && (hasSecret || settings.RequireOriginSecret || settings.KnownProxies.Length > 0 || settings.KnownNetworks.Length > 0))
            problems.Add("ForwardedHeaders:Enabled is false but other ForwardedHeaders settings are present; they would do nothing. Set Enabled=true or remove them.");

        return problems;
    }

    public static void EnsureValid(ForwardedHeadersSettings settings)
    {
        var problems = Problems(settings);
        if (problems.Count > 0) throw new InvalidOperationException("Invalid ForwardedHeaders configuration: " + string.Join(" ", problems));
    }

    public static IServiceCollection AddJobHotForwardedHeaders(this IServiceCollection services, IConfiguration configuration)
    {
        var settings = Load(configuration);
        services.AddSingleton(settings);
        if (!settings.Enabled) return services;

        services.Configure<ForwardedHeadersOptions>(options =>
        {
            options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            options.ForwardLimit = settings.ForwardLimit;

            if (settings.OriginSecret.Length > 0)
            {
                // The secret is the proof of origin (OriginSecretGate), so the peer's address is irrelevant: empty lists mean "do not check the peer".
                options.KnownProxies.Clear();
                options.KnownIPNetworks.Clear();
            }
            else if (settings.KnownProxies.Length > 0 || settings.KnownNetworks.Length > 0)
            {
                options.KnownProxies.Clear();
                options.KnownIPNetworks.Clear();
                foreach (var proxy in settings.KnownProxies) options.KnownProxies.Add(IPAddress.Parse(proxy));
                foreach (var network in settings.KnownNetworks) options.KnownIPNetworks.Add(IPNetwork.Parse(network));
            }
            // else: ASP.NET's default, which trusts loopback only (a proxy on the same host).
        });

        return services;
    }

    /// <summary>Call first in the pipeline, before anything that reads the client address (the rate limiter does).</summary>
    public static IApplicationBuilder UseJobHotForwardedHeaders(this IApplicationBuilder app)
    {
        var settings = app.ApplicationServices.GetRequiredService<ForwardedHeadersSettings>();
        if (!settings.Enabled) return app;

        if (settings.OriginSecret.Length > 0) app.UseMiddleware<OriginSecretGate>();
        return app.UseForwardedHeaders();
    }
}

/// <summary>
/// Lets <c>X-Forwarded-For</c> / <c>-Proto</c> through only when the request carries the shared secret (NEW-135). Without it those headers are
/// removed before <c>UseForwardedHeaders</c> runs, so a visitor cannot pick their own address (and thereby dodge or hijack a rate limit)
/// by sending one. The secret header itself is removed always, so it never reaches an endpoint, a log or an error page.
/// </summary>
public sealed class OriginSecretGate(RequestDelegate next, ForwardedHeadersSettings settings)
{
    // Compared as SHA-256 digests with a fixed-time comparison: neither the content nor the length of the secret leaks through timing.
    private readonly byte[] _expected = SHA256.HashData(Encoding.UTF8.GetBytes(settings.OriginSecret));

    public async Task InvokeAsync(HttpContext context)
    {
        var headers = context.Request.Headers;
        var presented = headers[ForwardedHeadersSetup.OriginSecretHeader];
        var trusted = presented.Count == 1
            && !string.IsNullOrEmpty(presented[0])
            && CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(presented[0]!)), _expected);

        headers.Remove(ForwardedHeadersSetup.OriginSecretHeader);

        if (!trusted)
        {
            headers.Remove("X-Forwarded-For");
            headers.Remove("X-Forwarded-Proto");
            headers.Remove("X-Forwarded-Host");

            if (settings.RequireOriginSecret && !context.Request.Path.StartsWithSegments("/health"))
            {
                await ExceptionHandling.WriteErrorAsync(context, StatusCodes.Status403Forbidden, "forbidden", "Không có quyền truy cập.", context.RequestAborted);
                return;
            }
        }

        await next(context);
    }
}
