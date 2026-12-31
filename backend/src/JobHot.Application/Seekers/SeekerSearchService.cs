using JobHot.Application.Abstractions;
using JobHot.Application.Common;

namespace JobHot.Application.Seekers;

/// <summary>What an employer sees of a seeker who opted in: never the address of their mailbox, their phone or their CV.</summary>
public sealed record OpenSeeker(int Id, string Name, string? Position, string? Experience, string? Industry, string? Location, string? Skills);

public sealed record SeekerFilter(string? Query, string? Industry, string? Experience, string? Location);

public sealed record ContactingEmployer(string Company, string Email, bool Verified);

public interface ISeekerSearchRepository
{
    Task<bool> IsOpenAsync(int userId, CancellationToken ct);
    Task SetOpenAsync(int userId, bool open, DateTime now, CancellationToken ct);

    /// <summary>Only live, active seeker accounts that opted in; newest opt-in first.</summary>
    Task<IReadOnlyList<OpenSeeker>> SearchAsync(SeekerFilter filter, int take, CancellationToken ct);

    Task<ContactingEmployer?> FindEmployerAsync(int userId, CancellationToken ct);

    /// <summary>The mailbox of a seeker who is still open, else null.</summary>
    Task<string?> FindOpenEmailAsync(int seekerId, CancellationToken ct);

    /// <summary>False when this employer already wrote to this person after <paramref name="since"/>; otherwise records the contact.</summary>
    Task<bool> TryRecordContactAsync(int employerId, int seekerId, DateTime since, DateTime now, CancellationToken ct);
}

/// <summary>FEAT-14: opt-in search. Only verified employers may look or write, and the platform carries the message.</summary>
public sealed class SeekerSearchService(ISeekerSearchRepository repository, IEmailSender email, TimeProvider clock)
{
    public const int MaxResults = 50;
    public static readonly TimeSpan ContactAgain = TimeSpan.FromDays(30);

    private static readonly Error NotVerified = new(ErrorKind.Forbidden, "seekers.not_verified", "Chỉ công ty đã xác minh mới tìm được ứng viên.");

    public Task<bool> IsOpenAsync(int userId, CancellationToken ct) => repository.IsOpenAsync(userId, ct);

    public Task SetOpenAsync(int userId, bool open, CancellationToken ct) => repository.SetOpenAsync(userId, open, clock.GetUtcNow().UtcDateTime, ct);

    public async Task<Result<IReadOnlyList<OpenSeeker>>> SearchAsync(int employerId, SeekerFilter filter, CancellationToken ct)
    {
        if (await repository.FindEmployerAsync(employerId, ct) is not { Verified: true }) return NotVerified;
        return Result<IReadOnlyList<OpenSeeker>>.Success(await repository.SearchAsync(filter, MaxResults, ct));
    }

    public async Task<Error?> ContactAsync(int employerId, int seekerId, string? message, CancellationToken ct)
    {
        if (await repository.FindEmployerAsync(employerId, ct) is not { Verified: true } employer) return NotVerified;
        var body = Input.Clean(message);
        if (body.Length is < 20 or > 2000) return new Error(ErrorKind.Validation, "seekers.message_length", "Lời nhắn cần từ 20 đến 2000 ký tự.");
        if (await repository.FindOpenEmailAsync(seekerId, ct) is not { } to) return new Error(ErrorKind.NotFound, "seekers.not_found", "Ứng viên không còn mở tìm việc.");
        var now = clock.GetUtcNow().UtcDateTime;
        if (!await repository.TryRecordContactAsync(employerId, seekerId, now - ContactAgain, now, ct))
            return new Error(ErrorKind.Conflict, "seekers.already_contacted", "Bạn đã liên hệ người này trong 30 ngày qua.");
        await email.SendCandidateMessageAsync(to, employer.Email, employer.Company, "Open to work", "Nhà tuyển dụng muốn liên hệ với bạn", body, ct);
        return null;
    }
}
