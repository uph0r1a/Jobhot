namespace JobHot.Application.Common;

public enum ErrorKind { Validation, Unauthorized, Forbidden, NotFound, Conflict }

/// <summary>
/// A failure with a stable machine-readable <paramref name="Code"/> (for i18n on the client) and a Vietnamese
/// <paramref name="Message"/> that is identical to what the PHP API returned, so the existing front end keeps working.
/// </summary>
public sealed record Error(ErrorKind Kind, string Code, string Message);

public readonly record struct Result<T>
{
    private readonly T? _value;
    private readonly Error? _error;

    private Result(T value) { _value = value; _error = null; }
    private Result(Error error) { _value = default; _error = error; }

    public bool IsSuccess => _error is null;
    public T Value => _error is null ? _value! : throw new InvalidOperationException("Result is a failure.");
    public Error Error => _error ?? throw new InvalidOperationException("Result is a success.");

    public static Result<T> Success(T value) => new(value);
    public static Result<T> Failure(Error error) => new(error);

    public static implicit operator Result<T>(Error error) => Failure(error);
}
