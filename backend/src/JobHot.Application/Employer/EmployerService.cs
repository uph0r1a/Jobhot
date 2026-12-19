using System.Globalization;
using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Application.Files;
using JobHot.Application.Jobs;
using JobHot.Domain;

namespace JobHot.Application.Employer;

public sealed record UpdateCompanyCommand(string? Company, string? Email, string? Phone, string? Address, string? Website, string? CompanySize, string? Industry, string? Bio);

public sealed record JobCommand(
    string? Title,
    string? Description,
    string? Requirements,
    string? Benefits,
    string? Responsibilities,
    string? Salary,
    string? Location,
    string? WorkType,
    string? Level,
    int? CategoryId,
    int? Quantity,
    string? Gender,
    string? Experience,
    string? Deadline,
    long? SalaryMin = null,
    long? SalaryMax = null,
    string? SalaryCurrency = null,
    bool SalaryNegotiable = false);

public sealed record CvDownload(string FileName, string ContentType, byte[] Content);

/// <summary>
/// What a signed-in employer can do. Callers have already proven the account is an active employer; every method here
/// additionally scopes to that employer's OWN jobs and applicants (a foreign id is always "not found").
/// </summary>
public sealed class EmployerService(IEmployerRepository employers, IUserRepository users, IFileStorage storage, TimeProvider clock)
{
    public const int MaxPageSize = 100;

    /// <summary>Vietnam has no daylight saving, so a fixed UTC+7 offset is enough for "today" (TODO §9: deadlines are end-of-day Asia/Ho_Chi_Minh).</summary>
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    private static readonly Error JobNotFound = new(ErrorKind.NotFound, "job.not_found", "Không tìm thấy tin tuyển dụng.");
    private static readonly Error ApplicationNotFound = new(ErrorKind.NotFound, "application.not_found", "Không tìm thấy đơn ứng tuyển.");

    // ---- company ------------------------------------------------------------------------------------------------
    public async Task<Result<EmployerCompany>> GetCompanyAsync(int employerId, CancellationToken ct)
    {
        var company = await employers.GetCompanyAsync(employerId, ct);
        return company is null ? new Error(ErrorKind.NotFound, "company.not_found", "Không tìm thấy thông tin.") : Result<EmployerCompany>.Success(company);
    }

    public async Task<Result<EmployerCompany>> UpdateCompanyAsync(int employerId, UpdateCompanyCommand command, CancellationToken ct)
    {
        var company = Input.Clean(command.Company);
        if (company.Length == 0) return Invalid("company.name_required", "Tên công ty không được để trống.");
        if (company.Length > 200) return Invalid("company.name_too_long", "Tên công ty tối đa 200 ký tự.");

        var email = Input.CleanOrNull(command.Email);
        if (email is not null && !Input.IsValidEmail(email)) return Invalid("auth.invalid_email", "Email không hợp lệ.");

        var website = Input.CleanOrNull(command.Website);
        if (website is not null && !IsHttpUrl(website)) return Invalid("company.invalid_website", "Website phải bắt đầu bằng http:// hoặc https://.");

        var phone = Input.CleanOrNull(command.Phone);
        var address = Input.CleanOrNull(command.Address);
        var size = Input.CleanOrNull(command.CompanySize);
        var industry = Input.CleanOrNull(command.Industry);
        var bio = Input.CleanOrNull(command.Bio);

        if (TooLong(phone, 20) || TooLong(address, 200) || TooLong(website, 255) || TooLong(size, 50) || TooLong(industry, 100) || TooLong(bio, 10_000))
            return Invalid("company.field_too_long", "Một trường thông tin quá dài.");

        if (email is not null && await users.EmailUsedByOtherAsync(email, employerId, ct))
            return new Error(ErrorKind.Conflict, "profile.email_taken", "Email này đã được sử dụng bởi tài khoản khác.");

        var update = new CompanyUpdate(company, email, phone, address, website, size, industry, bio);
        if (!await employers.UpdateCompanyAsync(employerId, update, ct)) return new Error(ErrorKind.NotFound, "company.not_found", "Không tìm thấy thông tin.");

        return await GetCompanyAsync(employerId, ct);
    }

    // ---- overview -----------------------------------------------------------------------------------------------
    public Task<EmployerSummary> GetSummaryAsync(int employerId, CancellationToken ct) => employers.GetSummaryAsync(employerId, ct);

    // ---- jobs ---------------------------------------------------------------------------------------------------
    public Task<PagedResult<EmployerJobSummary>> ListJobsAsync(int employerId, string? status, int? page, int? pageSize, CancellationToken ct)
    {
        var parsed = ParseStatus(status);
        return employers.ListJobsAsync(employerId, parsed, Math.Max(1, page ?? 1), Math.Clamp(pageSize ?? 20, 1, MaxPageSize), ct);
    }

    public async Task<Result<Job>> GetJobAsync(int employerId, int jobId, CancellationToken ct)
    {
        var job = jobId > 0 ? await employers.FindOwnedJobAsync(employerId, jobId, ct) : null;
        return job is null ? JobNotFound : Result<Job>.Success(job);
    }

    /// <summary>A new posting starts as <c>pending</c>: an administrator approves it before it is public (the existing approve-job flow).</summary>
    public async Task<Result<Job>> CreateJobAsync(int employerId, JobCommand command, CancellationToken ct)
    {
        var fields = await ValidateJobAsync(command, ct);
        if (!fields.IsSuccess) return fields.Error;

        var company = await employers.GetCompanyAsync(employerId, ct);
        if (company is null) return new Error(ErrorKind.NotFound, "company.not_found", "Không tìm thấy thông tin.");
        if (string.IsNullOrWhiteSpace(company.Company))
            return Invalid("company.name_required", "Vui lòng cập nhật tên công ty trước khi đăng tin.");

        var created = new NewJob(fields.Value, company.Company, company.Website, company.CompanySize, company.Industry, company.Address, company.Bio);
        var id = await employers.CreateJobAsync(employerId, created, ct);
        return await GetJobAsync(employerId, id, ct);
    }

    public async Task<Result<Job>> UpdateJobAsync(int employerId, int jobId, JobCommand command, CancellationToken ct)
    {
        var fields = await ValidateJobAsync(command, ct);
        if (!fields.IsSuccess) return fields.Error;
        if (jobId <= 0 || !await employers.UpdateJobAsync(employerId, jobId, fields.Value, ct)) return JobNotFound;

        return await GetJobAsync(employerId, jobId, ct);
    }

    public async Task<Result<Unit>> CloseJobAsync(int employerId, int jobId, CancellationToken ct)
    {
        if (jobId <= 0 || !await employers.SetJobStatusAsync(employerId, jobId, JobStatus.Closed, ct)) return JobNotFound;
        return Result<Unit>.Success(default);
    }

    /// <summary>A closed posting goes back to <c>pending</c>, not straight to <c>active</c>: re-publishing needs admin approval again.</summary>
    public async Task<Result<Unit>> ReopenJobAsync(int employerId, int jobId, CancellationToken ct)
    {
        var job = await GetJobAsync(employerId, jobId, ct);
        if (!job.IsSuccess) return job.Error;
        if (job.Value.Status != JobStatus.Closed) return new Error(ErrorKind.Conflict, "job.not_closed", "Chỉ có thể mở lại tin đã đóng.");

        await employers.SetJobStatusAsync(employerId, jobId, JobStatus.Pending, ct);
        return Result<Unit>.Success(default);
    }

    public async Task<Result<Unit>> DeleteJobAsync(int employerId, int jobId, CancellationToken ct)
    {
        var outcome = jobId > 0 ? await employers.DeleteJobWithoutApplicationsAsync(employerId, jobId, ct) : DeleteJobOutcome.NotFound;

        return outcome switch
        {
            DeleteJobOutcome.Deleted => Result<Unit>.Success(default),
            DeleteJobOutcome.HasApplications => new Error(ErrorKind.Conflict, "job.has_applications", "Không thể xóa tin đã có ứng viên. Hãy đóng tin thay vì xóa."),
            _ => JobNotFound,
        };
    }

    // ---- applicants ---------------------------------------------------------------------------------------------
    public async Task<Result<PagedResult<Applicant>>> ListApplicantsAsync(int employerId, int? jobId, string? status, int? page, int? pageSize, CancellationToken ct)
    {
        ApplicationStatus? parsed = null;
        if (!string.IsNullOrWhiteSpace(status))
        {
            if (!TryParseApplicationStatus(status, out var value)) return InvalidStatus();
            parsed = value;
        }

        var result = await employers.ListApplicantsAsync(employerId, jobId, parsed, Math.Max(1, page ?? 1), Math.Clamp(pageSize ?? 20, 1, MaxPageSize), ct);
        return Result<PagedResult<Applicant>>.Success(result);
    }

    public async Task<Result<Unit>> SetApplicationStatusAsync(int employerId, int applicationId, string? status, CancellationToken ct)
    {
        if (!TryParseApplicationStatus(status, out var parsed) || parsed == ApplicationStatus.Withdrawn) return InvalidStatus();
        if (applicationId <= 0 || !await employers.UpdateApplicationStatusAsync(employerId, applicationId, parsed, ct)) return ApplicationNotFound;

        return Result<Unit>.Success(default);
    }

    public async Task<Result<CvDownload>> GetCvAsync(int employerId, int applicationId, CancellationToken ct)
    {
        var cv = applicationId > 0 ? await employers.FindApplicantCvAsync(employerId, applicationId, ct) : null;
        if (cv is null) return ApplicationNotFound;

        var unavailable = new Error(ErrorKind.NotFound, "cv.not_available", "Ứng viên chưa tải CV lên.");

        // The CV in file storage: the type was decided from the file's magic bytes when it was uploaded, not by the client.
        if (cv.StorageKey is not null)
        {
            var stored = await storage.ReadAsync(cv.StorageKey, ct);
            if (stored is null) return unavailable;
            return Result<CvDownload>.Success(new CvDownload(SafeFileName(cv.FileName), cv.ContentType ?? "application/octet-stream", stored));
        }

        // Rows from before file storage (until MIG-04 imports them): the old base64 data URL.
        if (string.IsNullOrEmpty(cv.LegacyData)) return unavailable;

        var separator = cv.LegacyData.IndexOf(";base64,", StringComparison.Ordinal);
        if (separator < 0 || !cv.LegacyData.StartsWith("data:", StringComparison.Ordinal)) return unavailable;

        var contentType = cv.LegacyData[5..separator];
        if (!AllowedCvTypes.Contains(contentType)) contentType = "application/octet-stream";

        try
        {
            var bytes = Convert.FromBase64String(cv.LegacyData[(separator + ";base64,".Length)..]);
            return Result<CvDownload>.Success(new CvDownload(SafeFileName(cv.FileName), contentType, bytes));
        }
        catch (FormatException)
        {
            return unavailable;
        }
    }

    // ---- helpers ------------------------------------------------------------------------------------------------
    private static readonly HashSet<string> AllowedCvTypes =
    [
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/octet-stream",
    ];

    private async Task<Result<JobFields>> ValidateJobAsync(JobCommand c, CancellationToken ct)
    {
        var title = Input.Clean(c.Title);
        var description = Input.Clean(c.Description);
        var location = Input.Clean(c.Location);
        var workType = Input.Clean(c.WorkType);
        var level = Input.Clean(c.Level);

        if (title.Length == 0 || description.Length == 0 || location.Length == 0 || workType.Length == 0 || level.Length == 0)
            return Invalid("job.missing_fields", "Thiếu thông tin bắt buộc (tiêu đề, mô tả, địa điểm, hình thức, cấp bậc).");
        if (title.Length > 200 || location.Length > 100 || workType.Length > 50 || level.Length > 50)
            return Invalid("job.field_too_long", "Một trường thông tin quá dài.");

        var salary = Input.CleanOrNull(c.Salary);
        var gender = Input.CleanOrNull(c.Gender);
        var experience = Input.CleanOrNull(c.Experience);
        var requirements = Input.CleanOrNull(c.Requirements);
        var benefits = Input.CleanOrNull(c.Benefits);
        var responsibilities = Input.CleanOrNull(c.Responsibilities);
        if (TooLong(salary, 100) || TooLong(gender, 50) || TooLong(experience, 50) || TooLong(description, 20_000)
            || TooLong(requirements, 20_000) || TooLong(benefits, 20_000) || TooLong(responsibilities, 20_000))
            return Invalid("job.field_too_long", "Một trường thông tin quá dài.");

        if (c.Quantity is < 1 or > 10_000) return Invalid("job.invalid_quantity", "Số lượng tuyển phải từ 1 đến 10.000.");

        if (!DateOnly.TryParseExact(Input.Clean(c.Deadline), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var deadline))
            return Invalid("job.invalid_deadline", "Hạn nộp hồ sơ không hợp lệ (định dạng yyyy-MM-dd).");
        if (deadline < Today()) return Invalid("job.deadline_in_past", "Hạn nộp hồ sơ không được ở trong quá khứ.");

        if (c.CategoryId is { } categoryId && !await employers.CategoryExistsAsync(categoryId, ct))
            return Invalid("job.invalid_category", "Danh mục không tồn tại.");

        var structured = ResolveSalary(c, salary);
        if (!structured.IsSuccess) return structured.Error;
        var (info, displayText) = structured.Value;

        return Result<JobFields>.Success(new JobFields(title, description, requirements, benefits, responsibilities, displayText, location, workType, level, c.CategoryId, c.Quantity, gender, experience, deadline,
            info.Min, info.Max, info.Currency, info.Negotiable));
    }

    /// <summary>
    /// Structured fields win and the display text is generated from them when it was not typed; a typed text alone is read with
    /// <see cref="SalaryText.Parse"/> so every posting has numbers when they can be understood. Text and numbers never disagree on the way in.
    /// </summary>
    private static Result<(SalaryInfo Info, string? Text)> ResolveSalary(JobCommand c, string? typedText)
    {
        var hasNumbers = c.SalaryMin is not null || c.SalaryMax is not null;
        if (!hasNumbers && !c.SalaryNegotiable) return Result<(SalaryInfo, string?)>.Success((SalaryText.Parse(typedText), typedText));

        var currency = string.IsNullOrWhiteSpace(c.SalaryCurrency) ? SalaryText.Vnd : c.SalaryCurrency.Trim().ToUpperInvariant();
        if (currency is not (SalaryText.Vnd or SalaryText.Usd)) return Invalid<(SalaryInfo, string?)>("job.invalid_salary_currency", "Đơn vị lương không hợp lệ (VND hoặc USD).");
        if (c.SalaryNegotiable && hasNumbers) return Invalid<(SalaryInfo, string?)>("job.salary_conflict", "Lương thỏa thuận không thể kèm mức lương cụ thể.");
        if (c.SalaryMin is < 0 or > SalaryText.MaxAmount || c.SalaryMax is < 0 or > SalaryText.MaxAmount)
            return Invalid<(SalaryInfo, string?)>("job.invalid_salary", "Mức lương không hợp lệ.");
        if (c.SalaryMin is { } lo && c.SalaryMax is { } hi && lo > hi) return Invalid<(SalaryInfo, string?)>("job.invalid_salary_range", "Lương tối thiểu không được lớn hơn lương tối đa.");

        var info = new SalaryInfo(c.SalaryMin, c.SalaryMax, currency, c.SalaryNegotiable);
        var text = typedText ?? SalaryText.Format(info);
        if (text is { Length: > 100 }) return Invalid<(SalaryInfo, string?)>("job.field_too_long", "Một trường thông tin quá dài.");
        return Result<(SalaryInfo, string?)>.Success((info, text));
    }

    private DateOnly Today() => DateOnly.FromDateTime((clock.GetUtcNow() + VietnamOffset).DateTime);

    private static JobStatus? ParseStatus(string? status) =>
        status?.Trim().ToLowerInvariant() switch
        {
            "pending" => JobStatus.Pending,
            "active" => JobStatus.Active,
            "closed" => JobStatus.Closed,
            _ => null, // empty or unknown = no filter
        };

    private static bool TryParseApplicationStatus(string? value, out ApplicationStatus status)
    {
        switch (value?.Trim().ToLowerInvariant())
        {
            case "new": status = ApplicationStatus.New; return true;
            case "reviewing": status = ApplicationStatus.Reviewing; return true;
            case "shortlisted": status = ApplicationStatus.Shortlisted; return true;
            case "interview": status = ApplicationStatus.Interview; return true;
            case "hired": status = ApplicationStatus.Hired; return true;
            case "rejected": status = ApplicationStatus.Rejected; return true;
            case "withdrawn": status = ApplicationStatus.Withdrawn; return true; // filterable; only the candidate may set it (see SetApplicationStatusAsync)
            default: status = default; return false;
        }
    }

    private static Error InvalidStatus() =>
        new(ErrorKind.Validation, "application.invalid_status", "Trạng thái không hợp lệ (new, reviewing, shortlisted, interview, hired, rejected).");

    private static bool IsHttpUrl(string value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);

    /// <summary>The name comes from the candidate; strip path separators, quotes and control characters before it reaches a header.</summary>
    private static string SafeFileName(string? name)
    {
        var builder = new StringBuilder();
        foreach (var c in (name ?? string.Empty).Normalize(NormalizationForm.FormC))
        {
            if (!char.IsControl(c) && c is not ('/' or '\\' or '"' or ':' or '*' or '?' or '<' or '>' or '|')) builder.Append(c);
        }

        var cleaned = builder.ToString().Trim().TrimStart('.');
        return cleaned.Length == 0 ? "cv.pdf" : cleaned.Length > 120 ? cleaned[..120] : cleaned;
    }

    private static Error Invalid(string code, string message) => new(ErrorKind.Validation, code, message);

    private static Result<T> Invalid<T>(string code, string message) => new Error(ErrorKind.Validation, code, message);

    private static bool TooLong(string? value, int max) => value is not null && value.Length > max;
}
