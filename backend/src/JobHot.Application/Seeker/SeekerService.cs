using System.Globalization;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Application.Files;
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
    string? Bio,
    string? Avatar,
    string? Cv,
    string? CvName);

/// <summary>What a signed-in job seeker can do. Callers have already proven the account is an active seeker.</summary>
public sealed class SeekerService(IJobRepository jobs, ISavedJobRepository saved, IApplicationRepository applications, IUserRepository users, FileStore files)
{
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

    public Task<PagedResult<SavedJob>> ListSavedPageAsync(int userId, int page, int pageSize, CancellationToken ct) => saved.ListPageAsync(userId, page, pageSize, ct);

    public Task<PagedResult<AppliedJob>> ListApplicationsPageAsync(int userId, int page, int pageSize, CancellationToken ct) => applications.ListPageAsync(userId, page, pageSize, ct);

    public async Task<Result<Unit>> ApplyAsync(int userId, int jobId, CancellationToken ct)
    {
        if (jobId <= 0) return MissingJobId;
        if (!await jobs.ExistsActiveAsync(jobId, ct)) return JobNotFound;

        return await applications.TryCreateAsync(userId, jobId, ct)
            ? Result<Unit>.Success(default)
            : new Error(ErrorKind.Conflict, "application.duplicate", "Bạn đã ứng tuyển vị trí này rồi.");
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

        if (TooLong(phone, 20) || TooLong(gender, 20) || TooLong(address, 200) || TooLong(position, 100)
            || TooLong(experience, 50) || TooLong(industry, 100) || TooLong(skills, 10_000) || TooLong(bio, 10_000))
            return Invalid("profile.field_too_long", "Một trường thông tin quá dài.");

        DateOnly? dob = null;
        var dobText = Input.CleanOrNull(command.Dob);
        if (dobText is not null)
        {
            if (!DateOnly.TryParseExact(dobText, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
                return Invalid("profile.invalid_dob", "Ngày sinh không hợp lệ.");
            dob = parsed;
        }

        // Both uploads are fully validated (header, size, base64, magic bytes) before anything is written anywhere.
        PreparedUpload? cv = null;
        if (!string.IsNullOrEmpty(command.Cv))
        {
            var prepared = files.Prepare(FileKinds.Cv, command.Cv, command.CvName);
            if (!prepared.IsSuccess) return prepared.Error;
            cv = prepared.Value;
        }

        // An unusable avatar is ignored, not an error: that is what the PHP API did and what the profile form expects.
        PreparedUpload? avatar = null;
        if (!string.IsNullOrEmpty(command.Avatar))
        {
            var prepared = files.Prepare(FileKinds.Avatar, command.Avatar, null);
            if (prepared.IsSuccess) avatar = prepared.Value;
        }

        if (email is not null && await users.EmailUsedByOtherAsync(email, userId, ct))
            return new Error(ErrorKind.Conflict, "profile.email_taken", "Email này đã được sử dụng bởi tài khoản khác.");

        var update = new SeekerProfileUpdate(name, email, phone, dob, gender, address, position, experience, skills, industry, bio, avatar?.Metadata, cv?.Metadata);

        // Bytes first, then the row that points at them; if the row cannot be written the bytes are taken back.
        if (cv is not null) await files.SaveAsync(cv, ct);
        if (avatar is not null) await files.SaveAsync(avatar, ct);

        bool updated;
        try
        {
            updated = await users.UpdateSeekerProfileAsync(userId, update, ct);
        }
        catch (Exception)
        {
            await files.DiscardAsync([cv, avatar]);
            throw;
        }

        if (!updated)
        {
            await files.DiscardAsync([cv, avatar]);
            return new Error(ErrorKind.NotFound, "profile.not_found", "Không tìm thấy thông tin người dùng.");
        }

        return await GetProfileAsync(userId, ct);
    }

    private static Error Invalid(string code, string message) => new(ErrorKind.Validation, code, message);

    private static bool TooLong(string? value, int max) => value is not null && value.Length > max;
}
