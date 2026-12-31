using System.Globalization;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Seeker;

public sealed record JobState(bool Applied, bool Saved);

/// <summary>Raw profile fields as the client sent them; <see cref="SeekerService"/> validates and normalises.</summary>
public sealed record UpdateProfileCommand(
    string? Name,
    string? Email,
    string? Phone,
    string? Dob,
    string? Gender,
    string? Address,
    string? Position,
    string? Experience,
    string? Skills,
    string? Industry,
    string? Bio, string? Education = null);

/// <summary>What a signed-in job seeker can do. Callers have already proven the account is an active seeker.</summary>
public sealed class SeekerService(IJobRepository jobs, ISavedJobRepository saved, IApplicationRepository applications, IUserRepository users, TimeProvider? clock = null, JobHot.Application.Notifications.INotifier? notifier = null)
{
    private const int MinimumAge = 15;
    private static readonly Error MissingJobId = new(ErrorKind.Validation, "job.missing_id", "Thiếu job_id.");
    private static readonly Error JobNotFound = new(ErrorKind.NotFound, "job.not_found", "Việc làm không tồn tại.");

    public async Task<Result<Unit>> SaveJobAsync(int userId, int jobId, CancellationToken ct)
    {
        if (jobId <= 0) return MissingJobId;
        if (!await jobs.ExistsActiveAsync(jobId, ct)) return JobNotFound;

        await saved.SaveAsync(userId, jobId, ct);
        return Result<Unit>.Success(default);
    }

    public async Task<Result<Unit>> UnsaveJobAsync(int userId, int jobId, CancellationToken ct)
    {
        if (jobId <= 0) return MissingJobId;

        await saved.RemoveAsync(userId, jobId, ct);
        return Result<Unit>.Success(default);
    }

    public async Task<Result<JobState>> GetJobStateAsync(int userId, int jobId, CancellationToken ct)
    {
        if (jobId <= 0) return MissingJobId;

        var applied = await applications.HasAppliedAsync(userId, jobId, ct);
        var isSaved = await saved.IsSavedAsync(userId, jobId, ct);
        return Result<JobState>.Success(new JobState(applied, isSaved));
    }

    public const int DefaultRecommended = 10;
    public const int MaxRecommended = 20;

    /// <summary>Jobs for the home page: the seeker's industry first, then the newest; never ones already applied to.</summary>
    public async Task<IReadOnlyList<Job>> ListRecommendedAsync(int userId, int? limit, CancellationToken ct)
    {
        var count = Math.Clamp(limit ?? DefaultRecommended, 1, MaxRecommended);
        var profile = await users.GetSeekerProfileAsync(userId, ct);
        return await jobs.ListRecommendedAsync(userId, profile?.Industry?.Trim(), count, ct);
    }

    public Task<IReadOnlyList<SavedJob>> ListSavedAsync(int userId, CancellationToken ct) => saved.ListAsync(userId, ct);

    public Task<IReadOnlyList<AppliedJob>> ListApplicationsAsync(int userId, CancellationToken ct) => applications.ListForUserAsync(userId, ct);

    public Task<PagedResult<SavedJob>> ListSavedPageAsync(int userId, int page, int pageSize, CancellationToken ct, int? listId = null) => saved.ListPageAsync(userId, page, pageSize, ct, listId);

    public Task<PagedResult<AppliedJob>> ListApplicationsPageAsync(int userId, int page, int pageSize, CancellationToken ct) => applications.ListPageAsync(userId, page, pageSize, ct);

    public async Task<Result<Unit>> WithdrawAsync(int userId, int applicationId, CancellationToken ct)
    {
        var outcome = applicationId > 0 ? await applications.WithdrawAsync(userId, applicationId, Now, ct) : WithdrawOutcome.NotFound;
        return outcome switch
        {
            WithdrawOutcome.Done => Result<Unit>.Success(default),
            WithdrawOutcome.Decided => new Error(ErrorKind.Conflict, "application.decided", "Đơn đã có kết quả nên không rút được."),
            _ => new Error(ErrorKind.NotFound, "application.not_found", "Không tìm thấy đơn ứng tuyển."),
        };
    }

    public async Task MarkApplicationsSeenAsync(int userId, IReadOnlyList<int>? ids, CancellationToken ct)
    {
        if (ids is not { Count: > 0 }) return;
        var wanted = ids.Take(Paging.MaxPageSize).ToList();
        await applications.MarkSeenAsync(userId, wanted, Now, ct);
        if (notifier is not null) await notifier.ApplicationsSeenAsync(userId, wanted);
    }

    private DateTime Now => (clock ?? TimeProvider.System).GetUtcNow().UtcDateTime;

    public async Task<Result<Unit>> ApplyAsync(int userId, int jobId, CancellationToken ct, string? coverLetter = null)
    {
        if (jobId <= 0) return MissingJobId;
        if (!await jobs.ExistsActiveAsync(jobId, ct)) return JobNotFound;

        var letter = Input.CleanOrNull(coverLetter);
        if (letter?.Length > 2000) return new Error(ErrorKind.Validation, "application.cover_letter_too_long", "Thư giới thiệu tối đa 2000 ký tự.");
        if (await applications.IsMissingRequiredCvAsync(userId, jobId, ct)) return new Error(ErrorKind.Validation, "application.cv_required", "Tin này yêu cầu CV. Hãy tải CV lên trước khi ứng tuyển.");

        if (!await applications.TryCreateAsync(userId, jobId, ct, letter)) return new Error(ErrorKind.Conflict, "application.duplicate", "Bạn đã ứng tuyển vị trí này rồi.");
        if (notifier is not null) await notifier.ApplicationReceivedAsync(userId, jobId);
        return Result<Unit>.Success(default);
    }

    public async Task<Result<SeekerProfile>> GetProfileAsync(int userId, CancellationToken ct)
    {
        var profile = await users.GetSeekerProfileAsync(userId, ct);
        return profile is null
            ? new Error(ErrorKind.NotFound, "profile.not_found", "Không tìm thấy thông tin người dùng.")
            : Result<SeekerProfile>.Success(profile);
    }

    public async Task<Result<SeekerProfile>> UpdateProfileAsync(int userId, UpdateProfileCommand command, CancellationToken ct)
    {
        var name = Input.Clean(command.Name);
        if (name.Length == 0) return Invalid("profile.name_required", "Họ và tên không được để trống.");
        if (name.Length > 100) return Invalid("profile.name_too_long", "Họ tên tối đa 100 ký tự.");
        if (!Input.IsValidName(name)) return Invalid("input.invalid_name", Input.InvalidNameMessage);

        var email = Input.CleanOrNull(command.Email);
        if (email is not null && !Input.IsValidEmail(email)) return Invalid("auth.invalid_email", "Email không hợp lệ.");

        var phone = Input.CleanOrNull(command.Phone);
        var gender = Input.CleanOrNull(command.Gender);
        var address = Input.CleanOrNull(command.Address);
        var position = Input.CleanOrNull(command.Position);
        var experience = Input.CleanOrNull(command.Experience);
        var industry = Input.CleanOrNull(command.Industry);
        var skills = Input.CleanOrNull(command.Skills);
        var bio = Input.CleanOrNull(command.Bio);

        // BUG-20: null = a client that does not know the field, so it is kept; empty clears it.
        var education = command.Education is null ? null : Input.Clean(command.Education);

        if (TooLong(education, 255) || TooLong(phone, 20) || TooLong(gender, 20) || TooLong(address, 200) || TooLong(position, 100)
            || TooLong(experience, 50) || TooLong(industry, 100) || TooLong(skills, 10_000) || TooLong(bio, 10_000))
            return Invalid("profile.field_too_long", "Một trường thông tin quá dài.");

        DateOnly? dob = null;
        var dobText = Input.CleanOrNull(command.Dob);
        if (dobText is not null)
        {
            if (!DateOnly.TryParseExact(dobText, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
                return Invalid("profile.invalid_dob", "Ngày sinh không hợp lệ.");
            // NEW-121: a birthday is in the past, and an account holder is at least 15 (Vietnam's general minimum working age).
            var today = JobCalendar.Today(clock ?? TimeProvider.System);
            if (parsed > today) return Invalid("profile.dob_in_future", "Ngày sinh không thể ở tương lai.");
            if (parsed > today.AddYears(-MinimumAge)) return Invalid("profile.too_young", "Bạn phải từ 15 tuổi trở lên.");
            if (parsed.Year < 1900) return Invalid("profile.invalid_dob", "Ngày sinh không hợp lệ.");
            dob = parsed;
        }

        // BUG-22: this form cannot move the account to another address; /me/account/email asks for the password and a mailed code.
        if (email is not null && (await users.FindByIdAsync(userId, ct))?.Email is { } current && !string.Equals(current, email, StringComparison.OrdinalIgnoreCase))
            return new Error(ErrorKind.Conflict, "profile.email_needs_confirmation", "Đổi email trong Cài đặt tài khoản: cần mật khẩu và mã xác nhận gửi tới email mới.");
        email = null;

        var update = new SeekerProfileUpdate(name, email, phone, dob, gender, address, position, experience, skills, industry, bio, education);
        if (!await users.UpdateSeekerProfileAsync(userId, update, ct))
            return new Error(ErrorKind.NotFound, "profile.not_found", "Không tìm thấy thông tin người dùng.");

        return await GetProfileAsync(userId, ct);
    }

    private static Error Invalid(string code, string message) => new(ErrorKind.Validation, code, message);

    private static bool TooLong(string? value, int max) => value is not null && value.Length > max;
}
