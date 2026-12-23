using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Admin;

public sealed record UpdateUserCommand(string? FullName, string? Email, string? Role, string? Status);

public sealed record UpdateAdminJobCommand(string? Status, string? Title, string? Company, string? Location, string? Salary);

public sealed record CategoryCommand(string? Name, string? Icon);

/// <summary>
/// Moderation: users, job postings and categories. Callers have already proven the account is an active administrator.
/// Differences from the PHP admin actions (ADR 0005): every write names what it did or fails (404 / 403 / 409 — never a
/// silent "success"), enum values are validated, administrator accounts cannot be edited or deleted here, and nobody can
/// be promoted to administrator through this API. Every successful write is appended to the audit trail (SEC-19) with the
/// acting administrator, a snapshot of the target and the fields changed (never their values, except role and status).
/// </summary>
public sealed class AdminService(IAdminRepository admin, IAuditLog audit, TimeProvider clock)
{
    public const int MaxPageSize = 100;
    public const string DefaultCategoryIcon = CategoryIcons.Default;

    private const int MaxCategoryNameLength = 100;

    private static readonly Error UserNotFound = new(ErrorKind.NotFound, "user.not_found", "Không tìm thấy người dùng.");
    private static readonly Error JobNotFound = new(ErrorKind.NotFound, "job.not_found", "Không tìm thấy tin tuyển dụng.");
    private static readonly Error CategoryNotFound = new(ErrorKind.NotFound, "category.not_found", "Không tìm thấy danh mục.");

    // ---- overview -----------------------------------------------------------------------------------------------
    public Task<AdminStats> GetStatsAsync(CancellationToken ct) => admin.GetStatsAsync(ct);

    // ---- users --------------------------------------------------------------------------------------------------
    /// <param name="page"><c>null</c> returns every match (the legacy contract has no paging).</param>
    public Task<PagedResult<AdminUserRow>> ListUsersAsync(string? search, string? role, string? status, int? page, int? pageSize, CancellationToken ct)
    {
        UserRole? parsedRole = Input.Clean(role).ToLowerInvariant() switch { "user" => UserRole.User, "employer" => UserRole.Employer, _ => null };
        UserStatus? parsedStatus = Input.Clean(status).ToLowerInvariant() switch { "active" => UserStatus.Active, "suspended" => UserStatus.Suspended, _ => null };

        return admin.ListUsersAsync(new AdminUserQuery(Input.CleanOrNull(search), parsedRole, parsedStatus, NormalizePage(page), NormalizePageSize(pageSize)), ct);
    }

    public async Task<Result<Unit>> UpdateUserAsync(int actorId, int id, UpdateUserCommand command, CancellationToken ct)
    {
        if (id <= 0) return Invalid("admin.invalid_id", "Thiếu user id.");

        string? fullName = null;
        if (command.FullName is not null)
        {
            fullName = Input.Clean(command.FullName);
            if (fullName.Length == 0) return Invalid("auth.name_required", "Họ tên không được để trống.");
            if (fullName.Length > 100) return Invalid("auth.name_too_long", "Họ tên tối đa 100 ký tự.");
        }

        string? email = null;
        if (command.Email is not null)
        {
            email = Input.Clean(command.Email);
            if (!Input.IsValidEmail(email)) return Invalid("auth.invalid_email", "Email không hợp lệ.");
        }

        UserRole? role = null;
        if (command.Role is not null)
        {
            switch (Input.Clean(command.Role).ToLowerInvariant())
            {
                case "user": role = UserRole.User; break;
                case "employer": role = UserRole.Employer; break;
                case "admin": return new Error(ErrorKind.Forbidden, "admin.role_not_assignable", "Không thể cấp quyền quản trị qua chức năng này.");
                default: return Invalid("admin.invalid_role", "Vai trò không hợp lệ (user, employer).");
            }
        }

        UserStatus? status = null;
        if (command.Status is not null)
        {
            switch (Input.Clean(command.Status).ToLowerInvariant())
            {
                case "active": status = UserStatus.Active; break;
                case "suspended": status = UserStatus.Suspended; break;
                default: return Invalid("admin.invalid_status", "Trạng thái không hợp lệ (active, suspended).");
            }
        }

        if (fullName is null && email is null && role is null && status is null)
            return Invalid("admin.no_changes", "Không có dữ liệu cập nhật.");

        var label = await admin.DescribeUserAsync(id, ct);
        var outcome = await admin.UpdateUserAsync(id, new AdminUserUpdate(fullName, email, role, status), ct);
        if (outcome == AdminOutcome.Done)
        {
            var changed = new List<string>();
            if (fullName is not null) changed.Add("fullName");
            if (email is not null) changed.Add("email");
            if (role is { } newRole) changed.Add($"role={newRole.ToString().ToLowerInvariant()}");
            if (status is { } newStatus) changed.Add($"status={newStatus.ToString().ToLowerInvariant()}");
            await AuditAsync(actorId, "user.update", "user", id, label, string.Join(", ", changed), ct);
        }

        return outcome switch
        {
            AdminOutcome.Done => Result<Unit>.Success(default),
            AdminOutcome.ProtectedAccount => Protected(),
            AdminOutcome.EmailTaken => new Error(ErrorKind.Conflict, "profile.email_taken", "Email này đã được sử dụng bởi tài khoản khác."),
            _ => UserNotFound,
        };
    }

    public async Task<Result<Unit>> DeleteUserAsync(int actorId, int id, CancellationToken ct)
    {
        if (id <= 0) return Invalid("admin.invalid_id", "Thiếu user id.");

        var label = await admin.DescribeUserAsync(id, ct);
        var outcome = await admin.DeleteUserAsync(id, ct);
        if (outcome == AdminOutcome.Done) await AuditAsync(actorId, "user.delete", "user", id, label, null, ct);

        return outcome switch
        {
            AdminOutcome.Done => Result<Unit>.Success(default),
            AdminOutcome.ProtectedAccount => Protected(),
            _ => UserNotFound,
        };
    }

    // ---- jobs ---------------------------------------------------------------------------------------------------
    public Task<PagedResult<AdminJobRow>> ListJobsAsync(string? search, string? status, int? page, int? pageSize, CancellationToken ct)
    {
        JobStatus? parsed = Input.Clean(status).ToLowerInvariant() switch
        {
            "pending" => JobStatus.Pending,
            "active" => JobStatus.Active,
            "closed" => JobStatus.Closed,
            _ => null,
        };

        return admin.ListJobsAsync(new AdminJobQuery(Input.CleanOrNull(search), parsed, NormalizePage(page), NormalizePageSize(pageSize)), ct);
    }

    public async Task<Result<Unit>> UpdateJobAsync(int actorId, int id, UpdateAdminJobCommand command, CancellationToken ct)
    {
        if (id <= 0) return Invalid("admin.invalid_id", "Thiếu job id.");

        JobStatus? status = null;
        if (command.Status is not null)
        {
            switch (Input.Clean(command.Status).ToLowerInvariant())
            {
                case "pending": status = JobStatus.Pending; break;
                case "active": status = JobStatus.Active; break;
                case "closed": status = JobStatus.Closed; break;
                default: return Invalid("admin.invalid_status", "Trạng thái không hợp lệ (pending, active, closed).");
            }
        }

        var title = Required(command.Title, 200, "job.title", "Tiêu đề");
        if (title.Error is { } titleError) return titleError;
        var company = Required(command.Company, 200, "job.company", "Tên công ty");
        if (company.Error is { } companyError) return companyError;
        var location = Required(command.Location, 100, "job.location", "Địa điểm");
        if (location.Error is { } locationError) return locationError;

        var salaryProvided = command.Salary is not null;
        var salary = Input.CleanOrNull(command.Salary);
        if (salary is { Length: > 100 }) return Invalid("job.field_too_long", "Mức lương tối đa 100 ký tự.");

        if (status is null && title.Value is null && company.Value is null && location.Value is null && !salaryProvided)
            return Invalid("admin.no_changes", "Không có dữ liệu cập nhật.");

        var label = await admin.DescribeJobAsync(id, ct);
        var outcome = await admin.UpdateJobAsync(id, new AdminJobUpdate(status, title.Value, company.Value, location.Value, salaryProvided, salary), ct);
        if (outcome != AdminOutcome.Done) return JobNotFound;

        var changed = new List<string>();
        if (status is { } newStatus) changed.Add($"status={newStatus.ToString().ToLowerInvariant()}");
        if (title.Value is not null) changed.Add("title");
        if (company.Value is not null) changed.Add("company");
        if (location.Value is not null) changed.Add("location");
        if (salaryProvided) changed.Add("salary");
        await AuditAsync(actorId, "job.update", "job", id, label, string.Join(", ", changed), ct);

        return Result<Unit>.Success(default);
    }

    public async Task<Result<Unit>> ApproveJobAsync(int actorId, int id, CancellationToken ct)
    {
        if (id <= 0) return Invalid("admin.invalid_id", "Thiếu job_id.");

        var label = await admin.DescribeJobAsync(id, ct);
        var outcome = await admin.ApproveJobAsync(id, ct);
        if (outcome == AdminOutcome.Done) await AuditAsync(actorId, "job.approve", "job", id, label, null, ct);

        return outcome switch
        {
            AdminOutcome.Done => Result<Unit>.Success(default),
            AdminOutcome.AlreadyActive => new Error(ErrorKind.Conflict, "job.already_active", "Tin tuyển dụng này đã được duyệt."),
            _ => JobNotFound,
        };
    }

    public async Task<Result<Unit>> DeleteJobAsync(int actorId, int id, CancellationToken ct)
    {
        if (id <= 0) return Invalid("admin.invalid_id", "Thiếu job_id.");

        var label = await admin.DescribeJobAsync(id, ct);
        if (await admin.DeleteJobAsync(id, ct) != AdminOutcome.Done) return JobNotFound;

        await AuditAsync(actorId, "job.delete", "job", id, label, null, ct);
        return Result<Unit>.Success(default);
    }

    // ---- categories ---------------------------------------------------------------------------------------------
    public Task<IReadOnlyList<AdminCategory>> ListCategoriesAsync(CancellationToken ct) => admin.ListCategoriesAsync(ct);

    public Task<PagedResult<AdminCategory>> ListCategoriesPageAsync(int page, int pageSize, CancellationToken ct) => admin.ListCategoriesPageAsync(page, pageSize, ct);

    public async Task<Result<int>> AddCategoryAsync(int actorId, CategoryCommand command, CancellationToken ct)
    {
        var checkedCommand = ValidateCategory(command);
        if (!checkedCommand.IsSuccess) return checkedCommand.Error;

        var id = await admin.AddCategoryAsync(checkedCommand.Value.Name, checkedCommand.Value.Icon, ct);
        if (id is not { } created) return NameTaken();

        await AuditAsync(actorId, "category.create", "category", created, checkedCommand.Value.Name, null, ct);
        return Result<int>.Success(created);
    }

    public async Task<Result<Unit>> UpdateCategoryAsync(int actorId, int id, CategoryCommand command, CancellationToken ct)
    {
        if (id <= 0) return Invalid("category.missing_fields", "Thiếu dữ liệu.");

        var checkedCommand = ValidateCategory(command);
        if (!checkedCommand.IsSuccess) return checkedCommand.Error;

        var before = await admin.DescribeCategoryAsync(id, ct);
        var outcome = await admin.UpdateCategoryAsync(id, checkedCommand.Value.Name, checkedCommand.Value.Icon, ct);
        if (outcome == AdminOutcome.Done) await AuditAsync(actorId, "category.update", "category", id, before, $"now \"{checkedCommand.Value.Name}\"", ct);

        return outcome switch
        {
            AdminOutcome.Done => Result<Unit>.Success(default),
            AdminOutcome.NameTaken => NameTaken(),
            _ => CategoryNotFound,
        };
    }

    public async Task<Result<Unit>> DeleteCategoryAsync(int actorId, int id, CancellationToken ct)
    {
        if (id <= 0) return Invalid("category.missing_fields", "Thiếu id.");

        var label = await admin.DescribeCategoryAsync(id, ct);
        if (await admin.DeleteCategoryAsync(id, ct) != AdminOutcome.Done) return CategoryNotFound;

        await AuditAsync(actorId, "category.delete", "category", id, label, null, ct);
        return Result<Unit>.Success(default);
    }

    // ---- inbox and audit trail (read-only) ----------------------------------------------------------------------
    public Task<PagedResult<ContactMessageRow>> ListMessagesAsync(string? search, int? page, int? pageSize, CancellationToken ct) =>
        admin.ListContactMessagesAsync(Input.CleanOrNull(search), NormalizePage(page) ?? 1, NormalizePageSize(pageSize), ct);

    public Task<RatingSummary> GetRatingSummaryAsync(CancellationToken ct) => admin.GetRatingSummaryAsync(ct);

    /// <param name="rating">1–5 filters to one star level; anything else is ignored.</param>
    public Task<PagedResult<RatingRow>> ListRatingsAsync(int? rating, int? page, int? pageSize, CancellationToken ct) =>
        admin.ListRatingsAsync(rating is >= 1 and <= 5 ? rating : null, NormalizePage(page) ?? 1, NormalizePageSize(pageSize), ct);

    /// <param name="action">e.g. <c>user.delete</c>; unknown values simply match nothing.</param>
    public Task<PagedResult<AuditRow>> ListAuditAsync(string? action, int? page, int? pageSize, CancellationToken ct) =>
        audit.ListAsync(new AuditQuery(Input.CleanOrNull(action), NormalizePage(page) ?? 1, NormalizePageSize(pageSize)), ct);

    // ---- helpers ------------------------------------------------------------------------------------------------
    private Task AuditAsync(int actorId, string action, string targetType, int? targetId, string? label, string? details, CancellationToken ct) =>
        audit.RecordAsync(new AuditEntry(actorId, action, targetType, targetId, Truncate(label, 255), Truncate(details, 1000), clock.GetUtcNow().UtcDateTime), ct);

    private static string? Truncate(string? text, int max) => text is { } value && value.Length > max ? value[..max] : text;

    private readonly record struct CleanCategory(string Name, string Icon);

    private static Result<CleanCategory> ValidateCategory(CategoryCommand command)
    {
        var name = Input.Clean(command.Name);
        if (name.Length == 0) return Invalid("category.name_required", "Tên danh mục không được để trống.");
        if (name.Length > MaxCategoryNameLength) return Invalid("category.name_too_long", "Tên danh mục tối đa 100 ký tự.");

        // UI-04: the stored value is an icon key from CategoryIcons; an emoji from an old client is turned into its key.
        var requested = Input.CleanOrNull(command.Icon);
        if (requested is { Length: > CategoryIcons.MaxLength }) return Invalid("category.icon_too_long", "Biểu tượng quá dài.");

        var icon = CategoryIcons.Normalize(requested);
        if (icon is null) return Invalid("category.icon_unknown", "Biểu tượng không hợp lệ.");

        return Result<CleanCategory>.Success(new CleanCategory(name, icon));
    }

    /// <summary>A text field that may be absent (null → untouched) but never blank once present.</summary>
    private static (string? Value, Error? Error) Required(string? raw, int max, string codePrefix, string label)
    {
        if (raw is null) return (null, null);

        var value = Input.Clean(raw);
        if (value.Length == 0) return (null, new Error(ErrorKind.Validation, $"{codePrefix}_required", $"{label} không được để trống."));
        if (value.Length > max) return (null, new Error(ErrorKind.Validation, $"{codePrefix}_too_long", $"{label} tối đa {max} ký tự."));

        return (value, null);
    }

    private static int? NormalizePage(int? page) => page is null ? null : Math.Max(1, page.Value);

    private static int NormalizePageSize(int? pageSize) => Math.Clamp(pageSize ?? 20, 1, MaxPageSize);

    private static Error Protected() => new(ErrorKind.Forbidden, "admin.protected_account", "Không thể chỉnh sửa hoặc xóa tài khoản quản trị.");

    private static Error NameTaken() => new(ErrorKind.Conflict, "category.name_taken", "Danh mục đã tồn tại.");

    private static Error Invalid(string code, string message) => new(ErrorKind.Validation, code, message);
}
