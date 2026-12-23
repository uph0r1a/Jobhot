using JobHot.Application.Files;
using JobHot.Domain;

namespace JobHot.Application.Abstractions;

public sealed record JobSearchCriteria(
    string? Keyword = null,
    string? WorkType = null,
    string? Level = null,
    string? Location = null,
    string? Category = null,
    /// <summary>1-based page; <c>null</c> returns every match (the legacy contract has no paging).</summary>
    int? Page = null,
    int PageSize = 20)
{
    public long Offset => (Math.Max(1, Page ?? 1) - 1L) * PageSize;
}

public sealed record PagedResult<T>(IReadOnlyList<T> Items, int Total);

public sealed record NewUser(string FullName, string Email, string PasswordHash, UserRole Role, string? Industry, string? Company, NewStoredFile? AvatarFile, string? ConsentVersion = null, DateTime? ConsentAtUtc = null);

public interface IJobRepository
{
    /// <summary>Only jobs with status <c>active</c> (SEC-05), newest first.</summary>
    Task<PagedResult<Job>> SearchActiveAsync(JobSearchCriteria criteria, CancellationToken ct);

    Task<Job?> FindActiveAsync(int id, CancellationToken ct);

    Task<IReadOnlyList<RelatedJob>> GetRelatedAsync(Job job, CancellationToken ct);

    Task<bool> ExistsActiveAsync(int id, CancellationToken ct);

    Task<SiteStats> GetStatsAsync(CancellationToken ct);

    /// <summary>
    /// Active jobs the user has not applied to, at most <paramref name="limit"/>: jobs whose category name equals <paramref name="industry"/> first, then the newest of the rest (so the list is ranked, not exclusive: BUG-14).
    /// </summary>
    Task<IReadOnlyList<Job>> ListRecommendedAsync(int userId, string? industry, int limit, CancellationToken ct);
}

public interface ICategoryRepository
{
    Task<IReadOnlyList<CategoryWithCount>> ListWithActiveCountsAsync(CancellationToken ct);

    /// <summary>One page of the same list, by name (then id), with the total number of categories (API-01).</summary>
    Task<PagedResult<CategoryWithCount>> ListPageAsync(int page, int pageSize, CancellationToken ct);
}

public interface IUserRepository
{
    Task<User?> FindByEmailAsync(string email, CancellationToken ct);

    Task<User?> FindByIdAsync(int id, CancellationToken ct);

    Task<bool> EmailExistsAsync(string email, CancellationToken ct);

    /// <summary>Inserts the user and returns the new id, or <c>null</c> when the e-mail was taken in the meantime (race).</summary>
    Task<int?> CreateAsync(NewUser user, CancellationToken ct);

    /// <summary>Role and status only — cheap enough to run on every authenticated request.</summary>
    Task<AccountState?> GetAccountStateAsync(int id, CancellationToken ct);

    Task<SeekerProfile?> GetSeekerProfileAsync(int id, CancellationToken ct);

    Task<bool> EmailUsedByOtherAsync(string email, int exceptUserId, CancellationToken ct);

    /// <summary>Writes only the columns named in <paramref name="update"/>; returns false when the user does not exist.</summary>
    Task<bool> UpdateSeekerProfileAsync(int id, SeekerProfileUpdate update, CancellationToken ct);

    /// <summary>
    /// Replaces the password hash of the account with this e-mail and stamps <c>password_changed_at</c> (UTC, whole seconds), which
    /// ends every session issued before it. Returns false when there is no such account.
    /// </summary>
    Task<bool> SetPasswordAsync(string email, string passwordHash, DateTime changedAtUtc, CancellationToken ct);

    /// <summary>
    /// Hash upgrade after a successful login (NEW-09): swaps <paramref name="currentHash"/> for <paramref name="newHash"/> only if that is still what is stored,
    /// so a password changed in the meantime is never overwritten. Does NOT touch <c>password_changed_at</c>: the password did not change, so no session ends.
    /// Returns false when nothing matched.
    /// </summary>
    Task<bool> UpgradePasswordHashAsync(int id, string currentHash, string newHash, CancellationToken ct);
}

/// <summary>
/// Everything a seeker may change. <c>null</c> for <c>AvatarFile</c>/<c>CvFile</c>/<c>Email</c> means "leave as is"; the text fields are always written (empty → null).
/// A file is the metadata row to insert: the repository links it to the user in the same transaction, the bytes are already in file storage.
/// </summary>
public sealed record SeekerProfileUpdate(
    string FullName,
    string? Email,
    string? Phone,
    DateOnly? Dob,
    string? Gender,
    string? Address,
    string? Position,
    string? Experience,
    string? Skills,
    string? Industry,
    string? Bio,
    NewStoredFile? AvatarFile,
    NewStoredFile? CvFile);

public interface ISavedJobRepository
{
    Task<bool> IsSavedAsync(int userId, int jobId, CancellationToken ct);

    /// <summary>Idempotent: saving an already saved job succeeds.</summary>
    Task SaveAsync(int userId, int jobId, CancellationToken ct);

    Task RemoveAsync(int userId, int jobId, CancellationToken ct);

    Task<IReadOnlyList<SavedJob>> ListAsync(int userId, CancellationToken ct);

    /// <summary>One page of the person's saved jobs, newest first, with the total (API-01).</summary>
    Task<PagedResult<SavedJob>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct);
}

public interface IApplicationRepository
{
    Task<bool> HasAppliedAsync(int userId, int jobId, CancellationToken ct);

    /// <summary>Returns false when the (user, job) pair already exists — also under a concurrent double submit.</summary>
    Task<bool> TryCreateAsync(int userId, int jobId, CancellationToken ct);

    Task<IReadOnlyList<AppliedJob>> ListForUserAsync(int userId, CancellationToken ct);

    /// <summary>One page of the person's applications, newest first, with the total (API-01).</summary>
    Task<PagedResult<AppliedJob>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct);
}

public interface IPasswordService
{
    string Hash(string password);

    /// <summary>Verifies against bcrypt hashes, including the <c>$2y$</c> hashes written by PHP's password_hash().</summary>
    bool Verify(string password, string hash);

    /// <summary>True when a hash that verified is weaker than what <see cref="Hash"/> writes today (older format or lower work factor), so the login should rewrite it (NEW-09).</summary>
    bool NeedsRehash(string hash);
}

/// <summary>
/// Fire-and-forget: implementations queue the message and return, so a slow mail server never slows a request down and
/// "does this account exist?" cannot be read from the response time (NEW-11).
/// </summary>
public interface IEmailSender
{
    Task SendWelcomeAsync(string toEmail, string toName, CancellationToken ct);

    Task SendPasswordResetCodeAsync(string toEmail, string code, CancellationToken ct);
}

/// <summary>Random secrets for the password-reset flow (cryptographic RNG; faked in tests).</summary>
public interface ISecretGenerator
{
    /// <summary>A uniformly random 6-digit code, zero-padded.</summary>
    string NewOtp();

    /// <summary>An unguessable single-use token (256 bits, URL-safe).</summary>
    string NewToken();
}

/// <summary>Keyed one-way hash (HMAC) so a leaked table does not reveal 6-digit codes. <paramref name="purpose"/> separates uses of the key.</summary>
public interface IHasher
{
    string Hash(string purpose, string value);
}

public sealed record CompanyUpdate(string Company, string? Email, string? Phone, string? Address, string? Website, string? CompanySize, string? Industry, string? Bio);

/// <summary>The fields an employer edits on a posting. <c>Salary</c> is the display text; the structured salary is always consistent with it.</summary>
public sealed record JobFields(
    string Title,
    string Description,
    string? Requirements,
    string? Benefits,
    string? Responsibilities,
    string? Salary,
    string Location,
    string WorkType,
    string Level,
    int? CategoryId,
    int? Quantity,
    string? Gender,
    string? Experience,
    DateOnly Deadline,
    long? SalaryMin = null,
    long? SalaryMax = null,
    string SalaryCurrency = "VND",
    bool SalaryNegotiable = false);

/// <summary>A new posting: the fields plus a snapshot of the company profile (the legacy schema repeats it on every job row).</summary>
public sealed record NewJob(JobFields Fields, string Company, string? Website, string? CompanySize, string? Field, string? Address, string? CompanyDescription);

public enum DeleteJobOutcome { Deleted, NotFound, HasApplications }

public interface IEmployerRepository
{
    Task<EmployerCompany?> GetCompanyAsync(int employerId, CancellationToken ct);

    Task<bool> UpdateCompanyAsync(int employerId, CompanyUpdate update, CancellationToken ct);

    Task<PagedResult<EmployerJobSummary>> ListJobsAsync(int employerId, JobStatus? status, int page, int pageSize, CancellationToken ct);

    /// <summary>The employer's OWN job in any status; <c>null</c> for someone else's job (never reveal that it exists).</summary>
    Task<Job?> FindOwnedJobAsync(int employerId, int jobId, CancellationToken ct);

    Task<int> CreateJobAsync(int employerId, NewJob job, CancellationToken ct);

    Task<bool> UpdateJobAsync(int employerId, int jobId, JobFields fields, CancellationToken ct);

    /// <summary>Returns false when the job is not the employer's.</summary>
    Task<bool> SetJobStatusAsync(int employerId, int jobId, JobStatus status, CancellationToken ct);

    /// <summary>Deletes only a job nobody applied to, in one atomic statement.</summary>
    Task<DeleteJobOutcome> DeleteJobWithoutApplicationsAsync(int employerId, int jobId, CancellationToken ct);

    Task<bool> CategoryExistsAsync(int categoryId, CancellationToken ct);

    Task<PagedResult<Applicant>> ListApplicantsAsync(int employerId, int? jobId, ApplicationStatus? status, int page, int pageSize, CancellationToken ct);

    Task<bool> UpdateApplicationStatusAsync(int employerId, int applicationId, ApplicationStatus status, CancellationToken ct);

    Task<ApplicationCv?> FindApplicantCvAsync(int employerId, int applicationId, CancellationToken ct);

    Task<EmployerSummary> GetSummaryAsync(int employerId, CancellationToken ct);
}

public sealed record NewContactMessage(string Name, string Email, string Message, string? Ip);

public sealed record NewRating(int Rating, string? Comment, string? Ip);

public interface IFeedbackRepository
{
    Task AddContactMessageAsync(NewContactMessage message, CancellationToken ct);

    Task AddRatingAsync(NewRating rating, CancellationToken ct);
}

// ---- administration ---------------------------------------------------------------------------------------------

/// <summary>What a repository did for an admin write. Anything but <c>Done</c> changed nothing (AGENTS.md: never report success for a no-op).</summary>
public enum AdminOutcome { Done, NotFound, ProtectedAccount, EmailTaken, NameTaken, AlreadyActive }

public sealed record AdminUserQuery(string? Search, UserRole? Role, UserStatus? Status, int? Page, int PageSize);

public sealed record AdminJobQuery(string? Search, JobStatus? Status, int? Page, int PageSize);

/// <summary><c>null</c> = leave the column alone.</summary>
public sealed record AdminUserUpdate(string? FullName, string? Email, UserRole? Role, UserStatus? Status);

/// <summary><c>null</c> = leave the column alone; for the salary, <paramref name="SalaryProvided"/> + a <c>null</c> salary clears it.</summary>
public sealed record AdminJobUpdate(JobStatus? Status, string? Title, string? Company, string? Location, bool SalaryProvided, string? Salary);

public interface IAdminRepository
{
    Task<AdminStats> GetStatsAsync(CancellationToken ct);

    /// <summary>Everyone except administrators, newest first. <c>Page == null</c> returns every match (legacy contract).</summary>
    Task<PagedResult<AdminUserRow>> ListUsersAsync(AdminUserQuery query, CancellationToken ct);

    /// <summary>Done / NotFound / ProtectedAccount (the target is an administrator) / EmailTaken.</summary>
    Task<AdminOutcome> UpdateUserAsync(int id, AdminUserUpdate update, CancellationToken ct);

    /// <summary>Closes the employer's postings, then deletes the account (one transaction). Done / NotFound / ProtectedAccount.</summary>
    Task<AdminOutcome> DeleteUserAsync(int id, CancellationToken ct);

    Task<PagedResult<AdminJobRow>> ListJobsAsync(AdminJobQuery query, CancellationToken ct);

    /// <summary>Done / NotFound.</summary>
    Task<AdminOutcome> UpdateJobAsync(int id, AdminJobUpdate update, CancellationToken ct);

    /// <summary>Sets the status to <c>active</c>. Done / NotFound / AlreadyActive.</summary>
    Task<AdminOutcome> ApproveJobAsync(int id, CancellationToken ct);

    /// <summary>Done / NotFound. Applications and saved-job rows of the posting go with it (database cascade).</summary>
    Task<AdminOutcome> DeleteJobAsync(int id, CancellationToken ct);

    Task<IReadOnlyList<AdminCategory>> ListCategoriesAsync(CancellationToken ct);

    /// <summary>One page of the same list, by id, with the total number of categories (API-01).</summary>
    Task<PagedResult<AdminCategory>> ListCategoriesPageAsync(int page, int pageSize, CancellationToken ct);

    /// <summary>The new id, or <c>null</c> when the name is already taken.</summary>
    Task<int?> AddCategoryAsync(string name, string icon, CancellationToken ct);

    /// <summary>Done / NotFound / NameTaken.</summary>
    Task<AdminOutcome> UpdateCategoryAsync(int id, string name, string icon, CancellationToken ct);

    /// <summary>Done / NotFound. Jobs of the category keep existing without one (foreign key SET NULL).</summary>
    Task<AdminOutcome> DeleteCategoryAsync(int id, CancellationToken ct);

    // Short human-readable snapshots for the audit trail, read BEFORE a write so a deleted row can still be named. null = no such row.
    Task<string?> DescribeUserAsync(int id, CancellationToken ct);

    Task<string?> DescribeJobAsync(int id, CancellationToken ct);

    Task<string?> DescribeCategoryAsync(int id, CancellationToken ct);

    // ---- inbox (read-only) ------------------------------------------------------------------------------------
    /// <summary>Newest first; <c>Search</c> matches name, e-mail and text.</summary>
    Task<PagedResult<ContactMessageRow>> ListContactMessagesAsync(string? search, int page, int pageSize, CancellationToken ct);

    Task<RatingSummary> GetRatingSummaryAsync(CancellationToken ct);

    /// <summary>Newest first; <c>Rating</c> (1–5) filters to one star level.</summary>
    Task<PagedResult<RatingRow>> ListRatingsAsync(int? rating, int page, int pageSize, CancellationToken ct);
}

// ---- audit trail ------------------------------------------------------------------------------------------------

public sealed record AuditQuery(string? Action, int Page, int PageSize);

/// <summary>Append-only record of administrator actions (SEC-19). There is deliberately no update or delete.</summary>
public interface IAuditLog
{
    Task RecordAsync(AuditEntry entry, CancellationToken ct);

    Task<PagedResult<AuditRow>> ListAsync(AuditQuery query, CancellationToken ct);
}

// ---- password reset ---------------------------------------------------------------------------------------------

public sealed record NewPasswordReset(string Email, string OtpHash, DateTime OtpExpiresAt, DateTime CreatedAt);

public interface IPasswordResetRepository
{
    Task<PasswordResetRecord?> FindLatestAsync(string email, CancellationToken ct);

    Task<int> CountSinceAsync(string email, DateTime sinceUtc, CancellationToken ct);

    /// <summary>Closes every earlier open request of that e-mail and stores the new one.</summary>
    Task CreateAsync(NewPasswordReset reset, CancellationToken ct);

    /// <summary>The newest request that is neither used, verified nor expired.</summary>
    Task<PasswordResetRecord?> FindOpenOtpAsync(string email, DateTime nowUtc, CancellationToken ct);

    /// <summary>Atomic increment; returns the new number of failed attempts.</summary>
    Task<int> RecordFailedAttemptAsync(int id, CancellationToken ct);

    /// <summary>Marks the request as dead (used) so it can never be verified or consumed.</summary>
    Task CloseAsync(int id, DateTime nowUtc, CancellationToken ct);

    /// <summary>Atomically turns an open code into a reset token; false when somebody else got there first.</summary>
    Task<bool> TryMarkVerifiedAsync(int id, string resetTokenHash, DateTime resetExpiresAt, DateTime nowUtc, CancellationToken ct);

    Task<PasswordResetRecord?> FindByResetTokenAsync(string resetTokenHash, CancellationToken ct);

    /// <summary>Atomically spends the reset token; false when it was already spent.</summary>
    Task<bool> TryConsumeAsync(int id, DateTime nowUtc, CancellationToken ct);

    Task CloseAllAsync(string email, DateTime nowUtc, CancellationToken ct);
}
