using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace JobHot.Api.Infrastructure;

public static partial class ExceptionHandling
{
    public const string LegacyPath = "/index.php";

    /// <summary>
    /// Last-resort handler: the exception goes to the log, the client only sees a generic message (SEC-13).
    /// The legacy route keeps the PHP envelope; everything else is an RFC 7807 problem.
    /// </summary>
    public static IApplicationBuilder UseJobHotExceptionHandler(this IApplicationBuilder app) =>
        app.UseExceptionHandler(errorApp => errorApp.Run(async context =>
        {
            var feature = context.Features.Get<IExceptionHandlerFeature>();

            // A client that sends a body over the limit (or a malformed request) is a 4xx, not a server error.
            if (feature?.Error is BadHttpRequestException bad)
            {
                var (code, message) = bad.StatusCode switch
                {
                    StatusCodes.Status413PayloadTooLarge => ("payload_too_large", "Dữ liệu gửi lên quá lớn."),
                    StatusCodes.Status415UnsupportedMediaType => ("unsupported_media_type", "Định dạng dữ liệu không được hỗ trợ."),
                    _ => ("bad_request", "Yêu cầu không hợp lệ."),
                };
                await WriteErrorAsync(context, bad.StatusCode, code, message, context.RequestAborted);
                return;
            }

            if (feature is not null)
            {
                var logger = context.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("JobHot.Api.Errors");
                LogUnhandled(logger, feature.Error);
            }

            await WriteErrorAsync(context, StatusCodes.Status500InternalServerError, "server_error", "Máy chủ gặp lỗi. Vui lòng thử lại sau.", context.RequestAborted);
        }));

    /// <summary>
    /// A 4xx/5xx under <c>/api</c> that nothing else wrote a body for (a missing or invalid token, an unknown route, a wrong method, an unsupported media type)
    /// becomes the same RFC 7807 problem with a stable <c>code</c> as every other error (API-01). Responses that already have a body are left alone.
    /// </summary>
    public static IApplicationBuilder UseJobHotStatusCodePages(this IApplicationBuilder app) =>
        app.UseStatusCodePages(context =>
        {
            var http = context.HttpContext;
            if (!http.Request.Path.StartsWithSegments("/api")) return Task.CompletedTask;

            var status = http.Response.StatusCode;
            var (code, message) = status switch
            {
                StatusCodes.Status401Unauthorized => ("auth.unauthenticated", "Bạn cần đăng nhập để thực hiện thao tác này."),
                StatusCodes.Status403Forbidden => ("auth.forbidden", "Bạn không có quyền thực hiện thao tác này."),
                StatusCodes.Status404NotFound => ("not_found", "Không tìm thấy."),
                StatusCodes.Status405MethodNotAllowed => ("method_not_allowed", "Phương thức không được hỗ trợ."),
                StatusCodes.Status415UnsupportedMediaType => ("unsupported_media_type", "Định dạng dữ liệu không được hỗ trợ."),
                >= 500 => ("server_error", "Máy chủ gặp lỗi. Vui lòng thử lại sau."),
                _ => ("bad_request", "Yêu cầu không hợp lệ."),
            };
            return WriteErrorAsync(http, status, code, message, http.RequestAborted);
        });

    public static async Task WriteErrorAsync(HttpContext context, int status, string code, string message, CancellationToken ct)
    {
        context.Response.StatusCode = status;

        if (context.Request.Path.Equals(LegacyPath, StringComparison.OrdinalIgnoreCase))
        {
            await Legacy.LegacyJson.WriteAsync(context.Response, success: false, message, Array.Empty<object>(), ct);
            return;
        }

        var problem = new ProblemDetails { Status = status, Title = message, Extensions = { ["code"] = code } };
        await context.Response.WriteAsJsonAsync(problem, options: null, contentType: "application/problem+json", cancellationToken: ct);
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Unhandled exception")]
    private static partial void LogUnhandled(ILogger logger, Exception exception);
}
