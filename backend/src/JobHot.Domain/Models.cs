namespace JobHot.Domain;

/// <summary>
/// A job posting. Timestamps are UTC for rows written since schema patch 004 (older rows keep the server-local time they were written with).
/// <c>Salary</c> is the display text; <c>SalaryMin/Max</c> are whole units of <c>SalaryCurrency</c> (VND or USD) when the text could be understood.
/// </summary>
public sealed record Job(
    int Id,
    int? EmployerId,
    int? CategoryId,
    string Title,
    string Company,
    string? Logo,
    string Location,
    string WorkType,
    string Level,
    string? Salary,
    string? Description,
    string? Requirements,
    string? Benefits,
    string? Responsibilities,
    int? Quantity,
    string? Gender,
    string? Experience,
    string? CompanyWebsite,
    string? CompanySize,
    string? CompanyField,
    string? CompanyAddress,
    string? CompanyDescription,
    int? Applicants,
    DateOnly? Deadline,
    JobStatus Status,
    DateTime? CreatedAt,
    string? CategoryName,
    string? CategoryIcon,
    long? SalaryMin = null,
    long? SalaryMax = null,
    string SalaryCurrency = "VND",
    bool SalaryNegotiable = false);

public sealed record RelatedJob(int Id, string Title, string Company, string? Salary, string Location);

public sealed record CategoryWithCount(int Id, string Name, string? Icon, int Count);

public sealed record SiteStats(int Jobs, int Companies, int Candidates);

public sealed record User(
    int Id,
    string FullName,
    string Email,
    string PasswordHash,
    UserRole Role,
    UserStatus Status,
    string? Industry,
    string? Company,
    string? Avatar);

/// <summary>The few facts needed to authorise a request; deliberately excludes the avatar, CV and password hash.</summary>
/// <param name="PasswordChangedAt">UTC, whole seconds; <c>null</c> = never changed since the column exists. A token issued before it is dead.</param>
public sealed record AccountState(int Id, UserRole Role, UserStatus Status, DateTime? PasswordChangedAt = null);

public sealed record SavedJob(
    int JobId,
    DateTime? SavedAt,
    string Title,
    string Company,
    string Location,
    string? Salary,
    string WorkType,
    string Level,
    string? Logo,
    DateOnly? Deadline);

public sealed record AppliedJob(
    int Id,
    int JobId,
    ApplicationStatus Status,
    DateTime? AppliedAt,
    string Title,
    string Company,
    string Location,
    string? Salary,
    string? Logo);

/// <summary>A job seeker's own profile. The CV and avatar bytes are not part of it — only the CV's file name.</summary>
public sealed record SeekerProfile(
    int Id,
    string FullName,
    string Email,
    string? Phone,
    DateOnly? Dob,
    string? Gender,
    string? Address,
    string? Position,
    string? Experience,
    string? Skills,
    string? Industry,
    string? Bio,
    string? Education,
    string? Avatar,
    string? CvName);

public sealed record EmployerCompany(
    string FullName,
    string Email,
    string? Company,
    string? Industry,
    string? Phone,
    string? Address,
    string? Bio,
    string? Website,
    string? CompanySize);

/// <summary>A row of the employer's own job list (no long texts) with how many people applied.</summary>
public sealed record EmployerJobSummary(
    int Id,
    string Title,
    string Location,
    string WorkType,
    string Level,
    string? Salary,
    JobStatus Status,
    DateOnly? Deadline,
    DateTime? CreatedAt,
    string? CategoryName,
    int ApplicationCount);

/// <summary>One application as the owning employer sees it. The avatar and the CV bytes are deliberately not included.</summary>
public sealed record Applicant(
    int ApplicationId,
    int JobId,
    string JobTitle,
    ApplicationStatus Status,
    DateTime? AppliedAt,
    int UserId,
    string FullName,
    string Email,
    string? Phone,
    string? Address,
    string? Position,
    string? Experience,
    string? Skills,
    bool HasCv,
    string? CvName);

/// <summary>
/// Where an applicant's CV is. <c>StorageKey</c> is set once the CV lives in file storage (the application's own snapshot, else the candidate's current CV);
/// <c>LegacyData</c> is the old base64 data URL, only filled for a row that has no stored file yet.
/// </summary>
public sealed record ApplicationCv(string? StorageKey, string? ContentType, string? FileName, string? LegacyData);

/// <summary>Metadata of a stored file, enough to serve it.</summary>
public sealed record StoredFileInfo(string StorageKey, string ContentType, string OriginalName);

// ---- administration ---------------------------------------------------------------------------------------------

/// <summary>A row of the admin user list. Admin accounts are never listed; the avatar, CV and password hash are never included.</summary>
public sealed record AdminUserRow(int Id, string FullName, string Email, UserRole Role, UserStatus Status, string? Company, string? Position, DateTime? CreatedAt);

/// <summary>A row of the admin job list (every status), with the real number of applications.</summary>
public sealed record AdminJobRow(
    int Id,
    string Title,
    string Company,
    string Location,
    string WorkType,
    string Level,
    string? Salary,
    JobStatus Status,
    DateTime? CreatedAt,
    DateOnly? Deadline,
    int ApplicationCount,
    int? CategoryId,
    string? CategoryName,
    string? CategoryIcon);

public sealed record AdminCategory(int Id, string Name, string? Icon, DateTime? CreatedAt, int JobCount);

/// <summary>Jobs per category over ALL statuses (the admin view; the public list only counts active jobs).</summary>
public sealed record CategoryStat(string Name, string? Icon, int JobCount);

public sealed record AdminStats(
    int TotalJobs,
    int ActiveJobs,
    int PendingJobs,
    int TotalUsers,
    int TotalEmployers,
    int TotalSeekers,
    int TotalCategories,
    int TotalApplications,
    IReadOnlyList<CategoryStat> CategoryStats);

/// <summary>Counters for the employer overview tab.</summary>
public sealed record EmployerSummary(int ActiveJobs, int PendingJobs, int ClosedJobs, int TotalApplicants, int NewApplicants, int ShortlistedApplicants);

// ---- password reset ---------------------------------------------------------------------------------------------

/// <summary>
/// One "I forgot my password" request. Only keyed hashes of the code and of the reset token are stored (SEC-15), all times are UTC.
/// </summary>
public sealed record PasswordResetRecord(
    int Id,
    string Email,
    string OtpHash,
    DateTime OtpExpiresAt,
    int Attempts,
    DateTime? VerifiedAt,
    string? ResetTokenHash,
    DateTime? ResetExpiresAt,
    DateTime? UsedAt,
    DateTime CreatedAt);

// ---- inbox + audit ----------------------------------------------------------------------------------------------

/// <summary>A message from the public contact form. The sender's IP address is stored but never shown.</summary>
public sealed record ContactMessageRow(int Id, string Name, string Email, string Message, DateTime? CreatedAt);

public sealed record RatingRow(int Id, int Rating, string? Comment, DateTime? CreatedAt);

/// <param name="Distribution">Number of ratings per star; index 0 = one star … index 4 = five stars.</param>
public sealed record RatingSummary(int Count, double Average, IReadOnlyList<int> Distribution);

/// <summary>What an administrator did. <c>TargetLabel</c> is a snapshot (e-mail, title …) because the target may be gone later.</summary>
public sealed record AuditEntry(int AdminId, string Action, string TargetType, int? TargetId, string? TargetLabel, string? Details, DateTime CreatedAt);

public sealed record AuditRow(int Id, int AdminId, string? AdminName, string? AdminEmail, string Action, string TargetType, int? TargetId, string? TargetLabel, string? Details, DateTime CreatedAt);
