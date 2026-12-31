using System.Text.Json;
using JobHot.Api.Infrastructure;
using JobHot.Application.Common;
using Microsoft.AspNetCore.Http.Features;

namespace JobHot.Api.ErrorTracking;

public static class ErrorTrackingSetup
{
    public const string ClientErrorsPath = "/client-errors";
    private const int MaxBody = 8 * 1024;
    private const int MaxFrames = 30;

    public static IServiceCollection AddJobHotErrorTracking(this IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<ErrorTrackingOptions>(configuration.GetSection(ErrorTrackingOptions.Section));
        services.AddSingleton<ErrorReporter>();
        services.AddSingleton<IErrorReporter>(sp => sp.GetRequiredService<ErrorReporter>());
        services.AddHttpClient(ErrorSender.ClientName, client => client.Timeout = TimeSpan.FromSeconds(5));
        services.AddHostedService<ErrorSender>();
        services.AddSingleton<ILoggerProvider, ErrorTrackingLoggerProvider>();
        return services;
    }

    /// <summary>
    /// <c>POST /api/v1/client-errors</c>: the browser reports an uncaught error to OUR API, which scrubs it and forwards it. So the tracker's address and key never reach the browser,
    /// the visitor's own address is never shared with the tracker, and the page's Content-Security-Policy needs no new origin. Anonymous, 8 KB at most, limited per address (RateLimiting.cs)
    /// and per minute in total (<see cref="ErrorTrackingOptions.MaxClientEventsPerMinute"/>). Always answers 204 when the body is acceptable, whether or not tracking is on.
    /// </summary>
    public static IEndpointRouteBuilder MapClientErrors(this IEndpointRouteBuilder api)
    {
        api.MapPost(ClientErrorsPath, async (HttpContext http, IErrorReporter reporter, CancellationToken ct) =>
        {
            http.Features.Get<IHttpMaxRequestBodySizeFeature>()!.MaxRequestBodySize = MaxBody;
            ClientErrorBody? body;
            try
            {
                body = await http.Request.ReadFromJsonAsync<ClientErrorBody>(ct);
            }
            catch (JsonException)
            {
                return ErrorResults.Problem(new Error(ErrorKind.Validation, "client_error.invalid", "Báo cáo lỗi không hợp lệ."));
            }

            if (body is not null && reporter.Enabled) reporter.TryCapture(ToEvent(body), fromBrowser: true);
            return Results.NoContent();
        })
            // bound by hand below
            .Accepts<ClientErrorBody>("application/json")
            .Produces(StatusCodes.Status204NoContent)
            .Problems(400);
        return api;
    }

    internal static ErrorEvent ToEvent(ClientErrorBody body)
    {
        var frames = (body.Frames ?? [])
            .Take(MaxFrames)
            .Select(f => new ErrorFrame(null, ErrorScrubber.Message(f.Function, 80), ErrorScrubber.FileName(f.File), Positive(f.Line), Positive(f.Column), InApp: true))
            .Reverse() // the browser sends the innermost call first, the tracker wants the oldest first
            .ToList();
        var type = ErrorScrubber.Message(body.Type, 80);
        var exception = new ErrorException(type.Length == 0 ? "Error" : type, ErrorScrubber.Message(body.Message), frames);
        return new ErrorEvent("javascript", "web", "error", ErrorScrubber.Path(body.Path), null, [exception]);
    }

    private static int? Positive(int? value) => value is > 0 and < 10_000_000 ? value : null;
}

public sealed record ClientErrorBody(string? Message, string? Type, string? Path, List<ClientErrorFrame>? Frames);

public sealed record ClientErrorFrame(string? File, string? Function, int? Line, int? Column);
