using JobHot.Application.Push;
using System.Globalization;
using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Application.Files;
using JobHot.Application.Jobs;
using JobHot.Domain;

namespace JobHot.Application.Employer;

public sealed record UpdateCompanyCommand(string? Company, string? Email, string? Phone, string? Address, string? Website, string? CompanySize, string? Industry, string? Bio, string? TaxCode = null);

public sealed record BulkStatusResult(int Changed, int Skipped);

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
    bool SalaryNegotiable = false, string? WorkMode = null, bool RequiresCv = false);

public sealed record CvDownload(string FileName, string ContentType, byte[] Content);

/// <summary>
/// What a signed-in employer can do. Callers have already proven the account is an active employer; every method here
/// additionally scopes to that employer's OWN jobs and applicants (a foreign id is always "not found").
/// </summary>
public sealed class EmployerService(IEmployerRepository employers, IUserRepository users, IFileStorage storage, TimeProvider clock, JobHot.Application.Push.IPushNotifier? push = null, IEmailSender? email = null, JobHot.Application.Notifications.INotifier? notifier = null)
{
    public const int MaxPageSize = 100;

    /// <summary>Vietnam has no daylight saving, so a fixed UTC+7 offset is enough for "today" (TODO §9: deadlines are end-of-day Asia/Ho_Chi_Minh).</summary>

    private static readonly Error JobNotFound = new(ErrorKind.NotFound, "job.not_found", "Không tìm thấy tin tuyển dụng.");
    private static readonly Error ApplicationNotFound = new(ErrorKind.NotFound, "application.not_found", "Không tìm thấy đơn ứng tuyển.");

    /// <summary>FEAT-28: the three fields the company form requires (src/lib/companyProfile.ts asks the same).</summary>
    private static bool IsComplete(EmployerCompany company) =>
        !string.IsNullOrWhiteSpace(company.Company) && !string.IsNullOrWhiteSpace(company.Address) && !string.IsNullOrWhiteSpace(company.Bio);

    private static Error ProfileIncomplete() =>
        new(ErrorKind.Validation, "company.profile_incomplete", "Vui lòng hoàn thiện hồ sơ công ty (tên, địa chỉ, mô tả) trước khi đăng tin.");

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
        if (!Input.IsValidName(company)) return Invalid("input.invalid_name", Input.InvalidNameMessage);

        var email = Input.CleanOrNull(command.Email);
        if (email is not null && !Input.IsValidEmail(email)) return Invalid("auth.invalid_email", "Email không hợp lệ.");

        var website = Sent(command.Website);
        if (website is { Length: > 0 } && !IsHttpUrl(website)) return Invalid("company.invalid_website", "Website phải bắt đầu bằng http:// hoặc https://.");

        var taxCode = Sent(command.TaxCode);
        if (taxCode is { Length: > 0 } && !CompanyChecks.IsTaxCode(taxCode)) return Invalid("company.invalid_tax_code", "Mã số thuế gồm 10 chữ số, hoặc 10 chữ số và đuôi chi nhánh (0123456789-001).");

        var phone = Sent(command.Phone);
        var address = Sent(command.Address);
        var size = Sent(command.CompanySize);
        var industry = Sent(command.Industry);
        var bio = Sent(command.Bio);

        if (TooLong(phone, 20) || TooLong(address, 200) || TooLong(website, 255) || TooLong(size, 50) || TooLong(industry, 100) || TooLong(bio, 10_000))
            return Invalid("company.field_too_long", "Một trường thông tin quá dài.");

        // BUG-22: this form cannot move the account to another address; /me/account/email asks for the password and a mailed code.
        if (email is not null && (await users.FindByIdAsync(employerId, ct))?.Email is { } current && !string.Equals(current, email, StringComparison.OrdinalIgnoreCase))
            return new Error(ErrorKind.Conflict, "profile.email_needs_confirmation", "Đổi email trong Cài đặt tài khoản: cần mật khẩu và mã xác nhận gửi tới email mới.");
        email = null;

        var update = new CompanyUpdate(company, email, phone, address, website, size, industry, bio, taxCode);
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

    /// <summary>
    /// A verified employer's posting goes live at once unless screening flags it (NEW-126, NEW-127); every other posting starts as
    /// <c>pending</c> and an administrator approves it.
    /// </summary>
    public async Task<Result<Job>> CreateJobAsync(int employerId, JobCommand command, CancellationToken ct)
    {
        var fields = await ValidateJobAsync(command, ct);
        if (!fields.IsSuccess) return fields.Error;

        var company = await employers.GetCompanyAsync(employerId, ct);
        if (company is null) return new Error(ErrorKind.NotFound, "company.not_found", "Không tìm thấy thông tin.");
        if (string.IsNullOrWhiteSpace(company.Company))
            return Invalid("company.name_required", "Vui lòng cập nhật tên công ty trước khi đăng tin.");
        if (!IsComplete(company)) return ProfileIncomplete();

        var screened = Screen(fields.Value);
        var status = company.Verified && screened.ScreeningFlags is null ? JobStatus.Active : JobStatus.Pending;
        var created = new NewJob(screened, company.Company, company.Website, company.CompanySize, company.Industry, company.Address, company.Bio, status);
        var id = await employers.CreateJobAsync(employerId, created, ct);
        return await GetJobAsync(employerId, id, ct);
    }

    public async Task<Result<Job>> UpdateJobAsync(int employerId, int jobId, JobCommand command, CancellationToken ct)
    {
        var fields = await ValidateJobAsync(command, ct);
        if (!fields.IsSuccess) return fields.Error;
        var current = jobId > 0 ? await employers.FindOwnedJobAsync(employerId, jobId, ct) : null;
        if (current is null) return JobNotFound;

        // A live posting goes back to the queue when screening flags it, or when an unverified employer changes what applicants read:
        // otherwise one approval would cover any later text.
        var screened = Screen(fields.Value);
        var company = await employers.GetCompanyAsync(employerId, ct);
        if (company is null || !IsComplete(company)) return ProfileIncomplete();
        var verified = company.Verified;
        screened = screened with { NeedsReview = screened.ScreeningFlags is not null || (!verified && ContentChanged(current, screened)) };
        if (!await employers.UpdateJobAsync(employerId, jobId, screened, ct)) return JobNotFound;

        return await GetJobAsync(employerId, jobId, ct);
    }

    public async Task<Result<Unit>> CloseJobAsync(int employerId, int jobId, CancellationToken ct)
    {
        if (jobId <= 0) return JobNotFound;
        var job = await GetJobAsync(employerId, jobId, ct);
        if (!job.IsSuccess) return job.Error;
        // A rejected posting stays rejected: closing it would let "reopen" publish it unreviewed.
        if (job.Value.Status == JobStatus.Rejected) return new Error(ErrorKind.Conflict, "job.rejected", "Tin bị từ chối: hãy sửa rồi gửi duyệt lại.");
        if (!await employers.SetJobStatusAsync(employerId, jobId, JobStatus.Closed, ct)) return JobNotFound;
        if (notifier is not null) await notifier.JobClosedAsync(jobId);
        return Result<Unit>.Success(default);
    }

    /// <summary>
    /// A closed posting goes back to <c>pending</c>, except for a verified employer whose text passes screening. A rejected posting is
    /// always reviewed again.
    /// </summary>
    public async Task<Result<Unit>> ReopenJobAsync(int employerId, int jobId, CancellationToken ct)
    {
        var job = await GetJobAsync(employerId, jobId, ct);
        if (!job.IsSuccess) return job.Error;
        if (job.Value.Status is not (JobStatus.Closed or JobStatus.Rejected)) return new Error(ErrorKind.Conflict, "job.not_closed", "Chỉ có thể mở lại tin đã đóng.");

        var j = job.Value;
        var flags = Join(JobScreening.Check([j.Title, j.Description, j.Requirements, j.Benefits, j.Responsibilities, j.Salary], j.Level, j.WorkType, j.SalaryMin, j.SalaryMax, j.SalaryCurrency));
        var verified = (await employers.GetCompanyAsync(employerId, ct))?.Verified == true;
        var status = verified && flags is null && j.Status == JobStatus.Closed ? JobStatus.Active : JobStatus.Pending;
        if (!await employers.SetJobStatusAsync(employerId, jobId, status, ct, flags)) return JobNotFound;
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
    public async Task<Result<PagedResult<Applicant>>> ListApplicantsAsync(int employerId, int? jobId, string? status, int? page, int? pageSize, CancellationToken ct, string? search = null, string? sort = null)
    {
        ApplicationStatus? parsed = null;
        if (!string.IsNullOrWhiteSpace(status))
        {
            if (!TryParseApplicationStatus(status, out var value)) return InvalidStatus();
            parsed = value;
        }

        var result = await employers.ListApplicantsAsync(employerId, jobId, parsed, Math.Max(1, page ?? 1), Math.Clamp(pageSize ?? 20, 1, MaxPageSize), ct,
            Input.CleanOrNull(search) is { } term ? term[..Math.Min(term.Length, 100)] : null,
            sort switch { "oldest" => ApplicantSort.Oldest, "name" => ApplicantSort.Name, _ => ApplicantSort.Newest });
        return Result<PagedResult<Applicant>>.Success(result);
    }

    public async Task<Result<Unit>> SetApplicationStatusAsync(int employerId, int applicationId, string? status, CancellationToken ct)
    {
        if (!TryParseApplicationStatus(status, out var parsed) || parsed == ApplicationStatus.Withdrawn) return InvalidStatus();

        return await ChangeStatusAsync(employerId, applicationId, parsed, ct) switch
        {
            StatusChange.NotFound => ApplicationNotFound,
            StatusChange.Withdrawn => new Error(ErrorKind.Conflict, "application.withdrawn", "Ứng viên đã rút đơn này."),
            _ => Result<Unit>.Success(default),
        };
    }

    public const int MaxBulk = 50;

    /// <summary>FEAT-02: the same change, with the same notifications, for several applications. Others' and withdrawn ones are skipped.</summary>
    public async Task<Result<BulkStatusResult>> SetApplicationStatusesAsync(int employerId, IReadOnlyList<int>? ids, string? status, CancellationToken ct)
    {
        if (!TryParseApplicationStatus(status, out var parsed) || parsed == ApplicationStatus.Withdrawn) return InvalidStatus();
        var wanted = (ids ?? []).Distinct().ToList();
        if (wanted.Count is 0 or > MaxBulk) return Invalid<BulkStatusResult>("application.invalid_selection", $"Hãy chọn từ 1 đến {MaxBulk} đơn.");

        var changed = 0;
        foreach (var id in wanted)
            if (await ChangeStatusAsync(employerId, id, parsed, ct) == StatusChange.Changed)
                changed++;

        return changed > 0
            ? Result<BulkStatusResult>.Success(new BulkStatusResult(changed, wanted.Count - changed))
            : new Error(ErrorKind.Conflict, "application.nothing_changed", "Không có đơn nào được thay đổi.");
    }

    private async Task<StatusChange> ChangeStatusAsync(int employerId, int applicationId, ApplicationStatus status, CancellationToken ct)
    {
        if (applicationId <= 0) return StatusChange.NotFound;
        var update = await employers.UpdateApplicationStatusAsync(employerId, applicationId, status, ct);

        // NEW-225 / FEAT-03: only a real change is worth telling the applicant about.
        if (update.Result == StatusChange.Changed)
        {
            push?.ApplicationStatusChanged(applicationId, status);
            if (notifier is not null) await notifier.ApplicationStatusAsync(applicationId, status);
            if (email is not null && update.Email is not null) await email.SendApplicationStatusAsync(update.Email, update.JobTitle ?? "", PushSender.Label(status), ct);
        }

        return update.Result;
    }

    public const int MaxNoteLength = 2000;

    public async Task<Result<Unit>> SetApplicationNoteAsync(int employerId, int applicationId, string? note, CancellationToken ct)
    {
        var text = Input.CleanOrNull(note);
        if (text?.Length > MaxNoteLength) return Invalid<Unit>("application.note_too_long", $"Ghi chú tối đa {MaxNoteLength} ký tự.");

        return applicationId > 0 && await employers.SetApplicationNoteAsync(employerId, applicationId, text, clock.GetUtcNow().UtcDateTime, ct)
            ? Result<Unit>.Success(default)
            : ApplicationNotFound;
    }

    public async Task<Result<Unit>> EmailCandidateAsync(int employerId, int applicationId, string? subject, string? message, CancellationToken ct)
    {
        var title = Input.Clean(subject);
        var body = Input.Clean(message);
        // A line break in a subject could add mail headers.
        if (title.Length is 0 or > 150 || title.Any(char.IsControl) || body.Length is 0 or > 5000)
            return Invalid<Unit>("application.invalid_message", "Cần tiêu đề (tối đa 150 ký tự) và nội dung (tối đa 5000 ký tự).");

        var contact = applicationId > 0 ? await employers.FindApplicantContactAsync(employerId, applicationId, ct) : null;
        if (contact is null) return ApplicationNotFound;
        if (contact.Withdrawn) return new Error(ErrorKind.Conflict, "application.withdrawn", "Ứng viên đã rút đơn này.");
        if (contact.Email is null) return new Error(ErrorKind.Conflict, "application.unreachable", "Tài khoản ứng viên không còn nhận thư.");

        return email is not null && await email.SendCandidateMessageAsync(contact.Email, contact.ReplyTo, contact.Company, contact.JobTitle, title, body, ct)
            ? Result<Unit>.Success(default)
            : new Error(ErrorKind.Conflict, "email.unavailable", "Chưa gửi được thư. Vui lòng thử lại sau.");
    }

    public async Task<Result<CvDownload>> GetCvAsync(int employerId, int applicationId, CancellationToken ct)
    {
        var cv = applicationId > 0 ? await employers.FindApplicantCvAsync(employerId, applicationId, ct) : null;
        if (cv is null) return ApplicationNotFound;
        if (cv.Withdrawn) return new Error(ErrorKind.NotFound, "cv.withdrawn", "Ứng viên đã rút đơn, CV không còn xem được.");

        var unavailable = new Error(ErrorKind.NotFound, "cv.not_available", "Ứng viên chưa tải CV lên.");

        // The type was decided from the file's magic bytes when it was uploaded, not by the client.
        if (cv.StorageKey is null) return unavailable;
        var stored = await storage.ReadAsync(cv.StorageKey, ct);
        if (stored is null) return unavailable;
        return Result<CvDownload>.Success(new CvDownload(SafeFileName(cv.FileName), cv.ContentType ?? "application/octet-stream", stored));
    }

    // ---- helpers ------------------------------------------------------------------------------------------------
    private async Task<Result<JobFields>> ValidateJobAsync(JobCommand c, CancellationToken ct)
    {
        var title = Input.Clean(c.Title);
        var description = Input.Clean(c.Description);
        var location = Input.Clean(c.Location);
        var workType = Input.Clean(c.WorkType);
        var level = Input.Clean(c.Level);

        if (title.Length == 0 || description.Length == 0 || location.Length == 0 || workType.Length == 0 || level.Length == 0)
            return Invalid("job.missing_fields", "Thiếu thông tin bắt buộc (tiêu đề, mô tả, địa điểm, hình thức, cấp bậc).");
        if (!JobOptions.WorkTypes.Contains(workType) || !JobOptions.Levels.Contains(level) || !JobOptions.Locations.Contains(location))
            return Invalid("job.invalid_option", "Hình thức, cấp bậc hoặc địa điểm không nằm trong danh sách.");
        if (title.Length > 200 || location.Length > 100 || workType.Length > 50 || level.Length > 50)
            return Invalid("job.field_too_long", "Một trường thông tin quá dài.");

        var salary = Input.CleanOrNull(c.Salary);
        var gender = Input.CleanOrNull(c.Gender);
        var experience = Input.CleanOrNull(c.Experience);
        if (experience is not null && !JobOptions.Experiences.Contains(experience)) return Invalid("job.invalid_option", "Kinh nghiệm không nằm trong danh sách.");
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

        var workMode = Input.CleanOrNull(c.WorkMode);
        if (workMode is not null && !WorkModes.All.Contains(workMode, StringComparer.Ordinal))
            return Invalid("job.invalid_work_mode", "Nơi làm việc không hợp lệ.");

        var structured = ResolveSalary(c, salary);
        if (!structured.IsSuccess) return structured.Error;
        var (info, displayText) = structured.Value;

        return Result<JobFields>.Success(new JobFields(title, description, requirements, benefits, responsibilities, displayText, location, workType, level, c.CategoryId, c.Quantity, gender, experience, deadline,
            info.Min, info.Max, info.Currency, info.Negotiable, WorkMode: workMode, RequiresCv: c.RequiresCv));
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

    private static JobFields Screen(JobFields f) =>
        f with { ScreeningFlags = Join(JobScreening.Check([f.Title, f.Description, f.Requirements, f.Benefits, f.Responsibilities, f.Salary], f.Level, f.WorkType, f.SalaryMin, f.SalaryMax, f.SalaryCurrency)) };

    private static string? Join(IReadOnlyList<string> flags) => flags.Count == 0 ? null : string.Join(',', flags);

    private static bool ContentChanged(Job old, JobFields f) =>
        !Same(old.Title, f.Title) || !Same(old.Description, f.Description) || !Same(old.Requirements, f.Requirements) || !Same(old.Benefits, f.Benefits)
        || !Same(old.Responsibilities, f.Responsibilities) || !Same(old.Salary, f.Salary) || !Same(old.Location, f.Location)
        || !Same(old.WorkType, f.WorkType) || !Same(old.Level, f.Level);

    /// <summary>A browser may send other line endings or Unicode forms for text the user did not touch.</summary>
    private static bool Same(string? a, string? b) => Input.Clean(a).ReplaceLineEndings("\n") == Input.Clean(b).ReplaceLineEndings("\n");

    private DateOnly Today() => JobCalendar.Today(clock);

    private static JobStatus? ParseStatus(string? status) =>
        status?.Trim().ToLowerInvariant() switch
        {
            "pending" => JobStatus.Pending,
            "active" => JobStatus.Active,
            "closed" => JobStatus.Closed,
            "rejected" => JobStatus.Rejected,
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

    /// <summary>NEW-13: null = the request did not carry the field, so it is kept; an empty string clears it.</summary>
    private static string? Sent(string? value) => value is null ? null : Input.Clean(value);

    private static bool TooLong(string? value, int max) => value is not null && value.Length > max;
}
