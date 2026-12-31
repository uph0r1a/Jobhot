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
    int PageSize = 20,
    /// <summary>NEW-108: keyset paging; when set, <see cref="Page"/> is ignored and the list starts after this row.</summary>
    JobHot.Application.Jobs.JobCursor? After = null)
{
    public long Offset => (Math.Max(1, Page ?? 1) - 1L) * PageSize;
}

public sealed record PagedResult<T>(IReadOnlyList<T> Items, int Total);

public sealed record NewUser(string FullName, string Email, string PasswordHash, UserRole Role, string? Industry, string? Company, NewStoredFile? AvatarFile, string? ConsentVersion = null, DateTime? ConsentAtUtc = null);

public sealed record SitemapJob(int Id, string Title, DateTime? CreatedAt);

public interface IJobRepository
{
    /// <summary>Only jobs with status <c>active</c> (SEC-05), newest first.</summary>
    Task<PagedResult<Job>> SearchActiveAsync(JobSearchCriteria criteria, CancellationToken ct);

    Task<Job?> FindActiveAsync(int id, CancellationToken ct);

    Task<IReadOnlyList<RelatedJob>> GetRelatedAsync(Job job, CancellationToken ct);

    Task<bool> ExistsActiveAsync(int id, CancellationToken ct);

    Task<SiteStats> GetStatsAsync(CancellationToken ct);

    /// <summary>A job in any status (not deleted), so the crawler page can tell "closed" (410) from "never public" (404). Never for a visitor's answer (SEC-05).</summary>
    Task<Job?> FindForSeoAsync(int id, CancellationToken ct);

    /// <summary>Open jobs (active, not past the deadline), newest first.</summary>
    Task<IReadOnlyList<SitemapJob>> ListSitemapJobsAsync(int limit, CancellationToken ct);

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

/// <summary>What <see cref="IUserRepository.SuspendAdminAsync"/> did. Anything but <c>Done</c> changed nothing.</summary>
public enum SuspendAdminOutcome { Done, NotFound, AlreadySuspended, LastActiveAdmin }

public interface IUserRepository
{
    /// <summary>FEAT-24: the language of this person's mails and push notices. <c>false</c> = no such live account.</summary>
    Task<bool> SetLanguageAsync(int id, string language, CancellationToken ct);

    Task<User?> FindByEmailAsync(string email, CancellationToken ct);

    Task<User?> FindByIdAsync(int id, CancellationToken ct);

    Task<bool> EmailExistsAsync(string email, CancellationToken ct);

    /// <summary>Inserts the user and returns the new id, or <c>null</c> when the e-mail was taken in the meantime (race).</summary>
    Task<int?> CreateAsync(NewUser user, CancellationToken ct);

    /// <summary>Role and status only — cheap enough to run on every authenticated request.</summary>
    Task<AccountState?> GetAccountStateAsync(int id, CancellationToken ct);

    Task<SeekerProfile?> GetSeekerProfileAsync(int id, CancellationToken ct);

    Task<bool> EmailUsedByOtherAsync(string email, int exceptUserId, CancellationToken ct);

    /// <summary>
    /// Inserts the <c>stored_files</c> row and makes it the user's current CV or avatar (by <see cref="NewStoredFile.Kind"/>), in one transaction. The old
    /// file's row and bytes are kept. Returns false when the user does not exist.
    /// </summary>
    Task<bool> AttachFileAsync(int userId, NewStoredFile file, CancellationToken ct);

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

    /// <summary>
    /// NEW-128: suspends an administrator and revokes its sessions, in one transaction. Never leaves the site without an active administrator, also when
    /// two operators run it at the same moment.
    /// </summary>
    Task<SuspendAdminOutcome> SuspendAdminAsync(int id, DateTime nowUtc, CancellationToken ct);
}

/// <summary>
/// The text fields a seeker may change. <c>null</c> for <c>Email</c> means "leave as is"; the others are always written (empty → null). Files are attached
/// separately (<see cref="IUserRepository.AttachFileAsync"/>).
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
    string? Bio, string? Education = null);

public interface ISavedJobRepository
{
    Task<bool> IsSavedAsync(int userId, int jobId, CancellationToken ct);

    /// <summary>Idempotent: saving an already saved job succeeds.</summary>
    Task SaveAsync(int userId, int jobId, CancellationToken ct);

    Task RemoveAsync(int userId, int jobId, CancellationToken ct);

    Task<IReadOnlyList<SavedJob>> ListAsync(int userId, CancellationToken ct);

    /// <summary>One page of the person's saved jobs, newest first, with the total (API-01).
    /// <paramref name="listId"/> (NEW-155): null = all, 0 = unsorted, otherwise one list.</summary>
    Task<PagedResult<SavedJob>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct, int? listId = null);
}

public enum StatusChange { NotFound, Unchanged, Changed, Withdrawn }

/// <summary>What an employer's status change did; the address is set only when the applicant should hear about it.</summary>
public sealed record StatusUpdate(StatusChange Result, string? Email = null, string? JobTitle = null);

public enum WithdrawOutcome { NotFound, Done, Decided }

public interface IApplicationRepository
{
    /// <summary>FEAT-03: the applicant takes their own application back. Done also when it already was; Decided once hired or rejected.</summary>
    Task<WithdrawOutcome> WithdrawAsync(int userId, int applicationId, DateTime now, CancellationToken ct);

    /// <summary>FEAT-03: marks the status changes of these applications (the user's own only) as seen.</summary>
    Task MarkSeenAsync(int userId, IReadOnlyCollection<int> applicationIds, DateTime now, CancellationToken ct);

    Task<bool> HasAppliedAsync(int userId, int jobId, CancellationToken ct);

    /// <summary>Returns false when the (user, job) pair already exists — also under a concurrent double submit.</summary>
    Task<bool> TryCreateAsync(int userId, int jobId, CancellationToken ct, string? coverLetter = null);

    /// <summary>FEAT-04: the job asks for a CV and this person has none on file.</summary>
    Task<bool> IsMissingRequiredCvAsync(int userId, int jobId, CancellationToken ct);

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
    /// <summary>FEAT-02: a message an employer writes to their candidate. <c>false</c> = it could not be queued.</summary>
    Task<bool> SendCandidateMessageAsync(string toEmail, string replyTo, string company, string jobTitle, string subject, string body, CancellationToken ct);

    Task SendWelcomeAsync(string toEmail, string toName, CancellationToken ct);

    Task SendPasswordResetCodeAsync(string toEmail, string code, CancellationToken ct);

    /// <summary>NEW-52: tells the employer a posting was turned down, and why.</summary>
    Task SendJobRejectedAsync(string toEmail, string jobTitle, string reason, CancellationToken ct);

    /// <summary>FEAT-06: the code goes to the new address, the notice to the old one.</summary>
    Task SendEmailChangeCodeAsync(string toEmail, string code, CancellationToken ct);

    /// <summary>NEW-231: the link that finishes a Facebook or Zalo sign-up.</summary>
    Task SendExternalSignUpAsync(string toEmail, string link, CancellationToken ct);

    Task SendEmailChangedNoticeAsync(string toEmail, CancellationToken ct);

    /// <summary>FEAT-16: confirms to the applicant that their application arrived.</summary>
    Task SendApplicationReceivedAsync(string toEmail, string jobTitle, string company, CancellationToken ct);

    /// <summary>FEAT-16: tells the employer a posting is now public.</summary>
    Task SendJobApprovedAsync(string toEmail, string jobTitle, CancellationToken ct);

    /// <summary>FEAT-03: tells the applicant their application moved.</summary>
    Task SendApplicationStatusAsync(string toEmail, string jobTitle, string statusLabel, CancellationToken ct);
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

public sealed record CompanyUpdate(string Company, string? Email, string? Phone, string? Address, string? Website, string? CompanySize, string? Industry, string? Bio, string? TaxCode = null);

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
    bool SalaryNegotiable = false,
    string? WorkMode = null, string? ScreeningFlags = null, bool NeedsReview = false, bool RequiresCv = false);

/// <summary>A new posting: the fields plus a snapshot of the company profile (the legacy schema repeats it on every job row).</summary>
public sealed record NewJob(JobFields Fields, string Company, string? Website, string? CompanySize, string? Field, string? Address, string? CompanyDescription, JobStatus Status = JobStatus.Pending);

public enum DeleteJobOutcome { Deleted, NotFound, HasApplications }

public interface IEmployerRepository
{
    /// <summary>FEAT-02: saves, or with <c>null</c> removes, the private note. <c>false</c> = not an application to this employer.</summary>
    Task<bool> SetApplicationNoteAsync(int employerId, int applicationId, string? note, DateTime now, CancellationToken ct);

    Task<ApplicantContact?> FindApplicantContactAsync(int employerId, int applicationId, CancellationToken ct);

    /// <summary>FEAT-09: sets (or with <c>null</c> removes) the company logo and copies it to the postings. <c>false</c> = no company row.</summary>
    Task<bool> SetLogoAsync(int employerId, NewStoredFile? file, CancellationToken ct);

    Task<EmployerCompany?> GetCompanyAsync(int employerId, CancellationToken ct);

    Task<bool> UpdateCompanyAsync(int employerId, CompanyUpdate update, CancellationToken ct);

    Task<PagedResult<EmployerJobSummary>> ListJobsAsync(int employerId, JobStatus? status, int page, int pageSize, CancellationToken ct);

    /// <summary>The employer's OWN job in any status; <c>null</c> for someone else's job (never reveal that it exists).</summary>
    Task<Job?> FindOwnedJobAsync(int employerId, int jobId, CancellationToken ct);

    Task<int> CreateJobAsync(int employerId, NewJob job, CancellationToken ct);

    Task<bool> UpdateJobAsync(int employerId, int jobId, JobFields fields, CancellationToken ct);

    /// <summary>Returns false when the job is not the employer's.</summary>
    Task<bool> SetJobStatusAsync(int employerId, int jobId, JobStatus status, CancellationToken ct, string? screeningFlags = null);

    /// <summary>Deletes only a job nobody applied to, in one atomic statement.</summary>
    Task<DeleteJobOutcome> DeleteJobWithoutApplicationsAsync(int employerId, int jobId, CancellationToken ct);

    Task<bool> CategoryExistsAsync(int categoryId, CancellationToken ct);

    Task<PagedResult<Applicant>> ListApplicantsAsync(int employerId, int? jobId, ApplicationStatus? status, int page, int pageSize, CancellationToken ct, string? search = null, ApplicantSort sort = ApplicantSort.Newest);

    /// <summary>Writes the status and its history entry. A withdrawn application stays withdrawn (FEAT-03).</summary>
    Task<StatusUpdate> UpdateApplicationStatusAsync(int employerId, int applicationId, ApplicationStatus status, CancellationToken ct);

    Task<ApplicationCv?> FindApplicantCvAsync(int employerId, int applicationId, CancellationToken ct);

    Task<EmployerSummary> GetSummaryAsync(int employerId, CancellationToken ct);
}

public sealed record NewContactMessage(string Name, string Email, string Message, string? Ip);

/// <summary>NEW-23: all that is kept about who rated is nothing. The submission id is a random value from the form, for the 24-hour edit.</summary>
public sealed record NewRating(int Rating, string? Comment, string? SubmissionId = null);

/// <summary><c>NotEligible</c>: it has no comment or fewer than four stars, so publishing it would show nothing.</summary>
public enum RatingPublication { Done, NotFound, NotEligible }

public interface IFeedbackRepository
{
    Task AddContactMessageAsync(NewContactMessage message, CancellationToken ct);

    /// <summary>
    /// Adds the rating, or, when its <c>SubmissionId</c> is already stored, applies <c>RatingPolicy.Repeat</c>. A replaced rating loses its
    /// publication, since an administrator approved the old text.
    /// </summary>
    Task<RatingSave> SaveRatingAsync(NewRating rating, DateTime nowUtc, CancellationToken ct);

    /// <summary>Published ratings of four stars or more that have a comment, newest first (FEAT-22).</summary>
    Task<IReadOnlyList<RatingRow>> ListFeaturedRatingsAsync(int take, CancellationToken ct);
}

// ---- administration ---------------------------------------------------------------------------------------------

/// <summary>What a repository did for an admin write. Anything but <c>Done</c> changed nothing (AGENTS.md: never report success for a no-op).</summary>
public enum AdminOutcome { Done, NotFound, ProtectedAccount, EmailTaken, NameTaken, AlreadyActive, WrongState, Stale, InUse, ReplacementNotFound }

public sealed record AdminUserQuery(string? Search, UserRole? Role, UserStatus? Status, int? Page, int PageSize, AdminSort? Sort = null);

public sealed record AdminJobQuery(string? Search, JobStatus? Status, int? Page, int PageSize, AdminSort? Sort = null, bool Archived = false);

/// <summary>A sort column of an admin table (UI-13). <c>null</c> in a query means newest first.</summary>
public sealed record AdminSort(string Key, bool Descending)
{
    public static readonly string[] UserKeys = ["created", "name", "email"];
    public static readonly string[] JobKeys = ["created", "title", "company", "applications"];

    public static readonly string[] CategoryKeys = ["id", "name", "jobs"];
    public static readonly string[] MessageKeys = ["created", "name", "email"];
    public static readonly string[] RatingKeys = ["created", "rating"];
    public static readonly string[] AuditKeys = ["created", "action"];

    /// <summary>"title" is ascending, "-title" descending. False for a key that is not on the list.</summary>
    public static bool TryParse(string? value, string[] keys, out AdminSort? sort)
    {
        sort = null;
        if (string.IsNullOrEmpty(value)) return true;
        var descending = value[0] == '-';
        var key = descending ? value[1..] : value;
        if (!keys.Contains(key)) return false;
        sort = new AdminSort(key, descending);
        return true;
    }
}

public enum ActivityKind { Users, Jobs, Applications }
/// <summary>Rows created in one Vietnam-time month.</summary>
public sealed record MonthlyCount(ActivityKind Kind, int Year, int Month, int Count);

/// <summary><c>null</c> = leave the column alone.</summary>
public sealed record AdminUserUpdate(string? FullName, string? Email, UserRole? Role, UserStatus? Status, string? Version = null);

/// <summary><c>null</c> = leave the column alone; for the salary, <paramref name="SalaryProvided"/> + a <c>null</c> salary clears it.</summary>
public sealed record AdminJobUpdate(JobStatus? Status, string? Title, string? Company, string? Location, bool SalaryProvided, string? Salary, string? Version = null);

public interface IAdminRepository
{
    Task<AdminStats> GetStatsAsync(CancellationToken ct);

    /// <summary>Sign-ups, postings and applications per month, from <paramref name="sinceUtc"/> on. Months without rows are absent.</summary>
    Task<IReadOnlyList<MonthlyCount>> GetMonthlyCountsAsync(DateTime sinceUtc, CancellationToken ct);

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
    Task<AdminOutcome> ApproveJobAsync(int id, CancellationToken ct, string? version = null);

    /// <summary>
    /// NEW-126: grants or withdraws the badge. <c>NotFound</c> = no such employer with a company row; <c>WrongState</c> = nothing changed
    /// (already in that state, or the company name is no longer the one the administrator looked at).
    /// </summary>
    Task<AdminOutcome> SetEmployerVerificationAsync(int userId, bool verified, string company, DateTime now, CancellationToken ct);

    /// <summary>Only a pending posting can be rejected (NEW-52).</summary>
    Task<AdminOutcome> RejectJobAsync(int id, string reason, CancellationToken ct, string? version = null);

    /// <summary>A closed posting goes live again; a rejected one goes back to the queue.</summary>
    Task<AdminOutcome> ReopenJobAsync(int id, CancellationToken ct, string? version = null);

    /// <summary>The employer to tell about a posting, or null when it has no live owner.</summary>
    Task<(string Email, string Title)?> FindJobOwnerAsync(int id, CancellationToken ct);

    /// <summary>Done / NotFound. Applications and saved-job rows of the posting go with it (database cascade).</summary>
    Task<AdminOutcome> DeleteJobAsync(int id, CancellationToken ct);

    Task<IReadOnlyList<AdminCategory>> ListCategoriesAsync(CancellationToken ct);

    /// <summary>One page of the same list, by id, with the total number of categories (API-01).</summary>
    Task<PagedResult<AdminCategory>> ListCategoriesPageAsync(int page, int pageSize, string? search, AdminSort? sort, CancellationToken ct);

    /// <summary>The new id, or <c>null</c> when the name is already taken.</summary>
    Task<int?> AddCategoryAsync(string name, string icon, CancellationToken ct);

    /// <summary>Done / NotFound / NameTaken.</summary>
    Task<AdminOutcome> UpdateCategoryAsync(int id, string name, string icon, CancellationToken ct, string? version = null);

    /// <summary>
    /// Done / NotFound / InUse / ReplacementNotFound, in one transaction (NEW-21). A category with postings that are not archived is deleted only
    /// with a replacement, which takes its postings and the accounts whose industry is this category's name.
    /// </summary>
    Task<AdminOutcome> DeleteCategoryAsync(int id, int? replacementId, CancellationToken ct);

    // Short human-readable snapshots for the audit trail, read BEFORE a write so a deleted row can still be named. null = no such row.
    Task<string?> DescribeUserAsync(int id, CancellationToken ct);

    Task<string?> DescribeJobAsync(int id, CancellationToken ct);

    Task<string?> DescribeCategoryAsync(int id, CancellationToken ct);

    // ---- contact inbox ----------------------------------------------------------------------------------------
    /// <summary>Newest first; <c>Search</c> matches name, e-mail and text.</summary>
    Task<PagedResult<ContactMessageRow>> ListContactMessagesAsync(string? search, int page, int pageSize, AdminSort? sort, CancellationToken ct, string? status = null);

    /// <summary>
    /// Sets the status; <c>resolved_at</c> becomes <paramref name="nowUtc"/> for "resolved" and empty otherwise. Returns the status it had before
    /// (equal to <paramref name="status"/> when nothing changed, which leaves the timestamp alone), or <c>null</c> when there is no such message.
    /// </summary>
    Task<string?> SetContactMessageStatusAsync(int id, string status, DateTime nowUtc, CancellationToken ct);

    Task<RatingSummary> GetRatingSummaryAsync(CancellationToken ct);

    /// <summary>Newest first; <c>Rating</c> (1–5) filters to one star level.</summary>
    Task<PagedResult<RatingRow>> ListRatingsAsync(int? rating, int page, int pageSize, AdminSort? sort, CancellationToken ct);

    Task<RatingPublication> SetRatingPublishedAsync(int id, bool published, CancellationToken ct);
}

// ---- audit trail ------------------------------------------------------------------------------------------------

public sealed record AuditQuery(string? Action, int Page, int PageSize, string? Search = null, AdminSort? Sort = null);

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
