using JobHot.Application.Common;

namespace JobHot.Api.Infrastructure;

public static class ErrorResults
{
    public static int StatusFor(ErrorKind kind) => kind switch
    {
        ErrorKind.Validation => StatusCodes.Status400BadRequest,
        ErrorKind.Unauthorized => StatusCodes.Status401Unauthorized,
        ErrorKind.Forbidden => StatusCodes.Status403Forbidden,
        ErrorKind.NotFound => StatusCodes.Status404NotFound,
        ErrorKind.Conflict => StatusCodes.Status409Conflict,
        _ => StatusCodes.Status500InternalServerError,
    };

    /// <summary>RFC 7807 problem with a stable <c>code</c> extension the client can translate.</summary>
    public static IResult Problem(Error error) =>
        Results.Problem(
            detail: error.Message,
            statusCode: StatusFor(error.Kind),
            extensions: new Dictionary<string, object?> { ["code"] = error.Code });
}
