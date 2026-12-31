using JobHot.Domain;

namespace JobHot.Infrastructure.Persistence;

// Persistence models for the MariaDB schema (legacy tables + backend/db/*.sql patches). They never leave this assembly: repositories project them to Domain records.

internal sealed class UserEntity
{
    /// <summary>Computed by the database (patch 023).</summary>
    public string? RowVersion { get; set; }
    public int Id { get; set; }
    public string FullName { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public UserRole Role { get; set; }
    public UserStatus Status { get; set; }
    /// <summary>UTC, whole seconds. Tokens issued before it are refused (SEC-16). Created by backend/db/003_session_revocation_and_audit.sql.</summary>
    public DateTime? PasswordChangedAt { get; set; }
    /// <summary><c>vi</c>, <c>en</c> or not chosen (patch 032).</summary>
    public string? Language { get; set; }
    public bool EmailVerificationRequired { get; set; }
    public DateTime? EmailVerifiedAt { get; set; }
    public string? Industry { get; set; }
    public string? Phone { get; set; }
    public DateOnly? Dob { get; set; }
    public string? Gender { get; set; }
    public string? Address { get; set; }
    public string? Position { get; set; }
    public string? Experience { get; set; }
    public string? Skills { get; set; }
    public string? Bio { get; set; }
    public string? Education { get; set; }
    /// <summary>The terms/privacy version the account agreed to at sign-up, and when (UTC). NULL for accounts that predate it or were created by the admin CLI. backend/db/006_consent_record.sql.</summary>
    public string? ConsentVersion { get; set; }
    public DateTime? ConsentAt { get; set; }
    public DateTime? CreatedAt { get; set; }
    /// <summary>Soft delete (patch 004): a deleted account cannot sign in, is not listed, and keeps its e-mail address reserved.</summary>
    public DateTime? DeletedAt { get; set; }
    /// <summary>The current CV / avatar file (patch 004). Patch 010 dropped the base64 columns they replaced.</summary>
    public int? CvFileId { get; set; }
    public int? AvatarFileId { get; set; }
    public StoredFileEntity? CvFile { get; set; }
    public StoredFileEntity? AvatarFile { get; set; }
    /// <summary>The company profile of an employer account (patch 004); <c>null</c> for seekers and admins.</summary>
    public EmployerEntity? Employer { get; set; }
}

/// <summary>The company profile, one row per employer account today (patch 004). A posting belongs to this row, not to the user.</summary>
/// <summary>Metadata of an uploaded file; the bytes are in file storage under <see cref="StorageKey"/> (patch 004).</summary>
internal sealed class StoredFileEntity
{
    public int Id { get; set; }
    public int? OwnerUserId { get; set; }
    public string Kind { get; set; } = "";
    public string StorageKey { get; set; } = "";
    public string OriginalName { get; set; } = "";
    public string ContentType { get; set; } = "";
    public long SizeBytes { get; set; }
    public string Sha256 { get; set; } = "";
    /// <summary>UTC.</summary>
    public DateTime CreatedAt { get; set; }
    public DateTime? DeletedAt { get; set; }
}

internal sealed class CompanyFollowEntity
{
    public int UserId { get; set; }
    public int EmployerId { get; set; }
    public DateTime CreatedAt { get; set; }
}

internal sealed class EmployerEntity
{
    public int? LogoFileId { get; set; }
    public int Id { get; set; }
    public int UserId { get; set; }
    public string? Name { get; set; }
    public string? Industry { get; set; }
    public string? Website { get; set; }
    public string? CompanySize { get; set; }
    public string? Address { get; set; }
    public string? Phone { get; set; }
    public string? Description { get; set; }
    public string? TaxCode { get; set; }
    /// <summary>UTC; <c>null</c> = not verified (NEW-126).</summary>
    public DateTime? VerifiedAt { get; set; }
    /// <summary>UTC.</summary>
    public DateTime CreatedAt { get; set; }
    /// <summary>UTC; set by the application on every change.</summary>
    public DateTime UpdatedAt { get; set; }
    public UserEntity User { get; set; } = null!;
}

internal sealed class CategoryEntity
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? Icon { get; set; }
    public DateTime? CreatedAt { get; set; }
    public List<JobEntity> Jobs { get; set; } = [];
}

internal sealed class JobEntity
{
    /// <summary>Computed by the database (patch 023).</summary>
    public string? RowVersion { get; set; }
    public int Id { get; set; }
    /// <summary>Owner of the posting (patch 004). Patch 010 dropped the legacy <c>employer_id</c> column.</summary>
    public int? CompanyId { get; set; }
    public int? CategoryId { get; set; }
    public string Title { get; set; } = "";
    public string Company { get; set; } = "";
    public string? Logo { get; set; }
    public string Location { get; set; } = "";
    public string WorkType { get; set; } = "";
    public string Level { get; set; } = "";
    public string? Salary { get; set; }
    public long? SalaryMin { get; set; }
    public long? SalaryMax { get; set; }
    public string SalaryCurrency { get; set; } = "VND";
    public bool SalaryNegotiable { get; set; }
    public string? Description { get; set; }
    public string? Requirements { get; set; }
    public string? Benefits { get; set; }
    public string? Responsibilities { get; set; }
    public int? Quantity { get; set; }
    public bool RequiresCv { get; set; }
    public string? Gender { get; set; }
    public string? Experience { get; set; }
    public string? WorkMode { get; set; }
    public string? RejectReason { get; set; }
    public string? ScreeningFlags { get; set; }
    public string? CompanyWebsite { get; set; }
    public string? CompanySize { get; set; }
    public string? CompanyField { get; set; }
    public string? CompanyAddress { get; set; }
    public string? CompanyDescription { get; set; }
    public int? Applicants { get; set; }
    public DateOnly? Deadline { get; set; }
    public JobStatus Status { get; set; }
    public DateTime? CreatedAt { get; set; }
    /// <summary>Soft delete (patch 004): the row stays so applications and saved-job rows keep their posting.</summary>
    public DateTime? DeletedAt { get; set; }
    public CategoryEntity? Category { get; set; }
    public EmployerEntity? Employer { get; set; }
}

internal sealed class ApplicationEntity
{
    public int Id { get; set; }
    public int JobId { get; set; }
    public int UserId { get; set; }
    public ApplicationStatus Status { get; set; }
    public DateTime? AppliedAt { get; set; }
    /// <summary>The CV the candidate had when applying; later profile changes do not touch it (NEW-20).</summary>
    public string? CoverLetter { get; set; }
    public int? CvFileId { get; set; }
    public StoredFileEntity? CvFile { get; set; }
    public JobEntity Job { get; set; } = null!;
    public UserEntity User { get; set; } = null!;
}

internal sealed class ApplicationEventEntity
{
    public int Id { get; set; }
    public int ApplicationId { get; set; }
    public string Status { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime? SeenAt { get; set; }
}

internal sealed class ApplicationNoteEntity
{
    public int ApplicationId { get; set; }
    public int EmployerId { get; set; }
    public string Note { get; set; } = "";
    public DateTime UpdatedAt { get; set; }
}

internal sealed class SessionEntity
{
    public ulong Id { get; set; }
    public int UserId { get; set; }
    /// <summary>The session id carried in the token.</summary>
    public string FamilyId { get; set; } = "";
    public string TokenHash { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? RevokedAt { get; set; }
    public string UserAgent { get; set; } = "";
}

internal sealed class EmailChangeEntity
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Email { get; set; } = "";
    public string TokenHash { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? VerifiedAt { get; set; }
    public int Attempts { get; set; }
}

internal sealed class ReminderPreferenceEntity
{
    public int UserId { get; set; }
    public bool Deadlines { get; set; }
    public bool StaleApplications { get; set; }
}

internal sealed class ReminderSentEntity
{
    public string Kind { get; set; } = "";
    public int RefId { get; set; }
    public int UserId { get; set; }
    public int Bucket { get; set; }
    public DateTime SentAt { get; set; }
}

internal sealed class SeekerOpenEntity
{
    public int UserId { get; set; }
    public DateTime OpenedAt { get; set; }
}

internal sealed class SeekerContactEntity
{
    public int EmployerId { get; set; }
    public int SeekerId { get; set; }
    public DateTime SentAt { get; set; }
}

internal sealed class SavedJobEntity
{
    public int Id { get; set; }
    public int JobId { get; set; }
    public int UserId { get; set; }
    public DateTime? SavedAt { get; set; }
    public int? ListId { get; set; }
    public JobEntity Job { get; set; } = null!;
}

internal sealed class ContactMessageEntity
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    public string Message { get; set; } = "";
    public string? Ip { get; set; }
    public DateTime? CreatedAt { get; set; }
    public DateTime? NotifiedAt { get; set; }
    /// <summary>Patch 018 (NEW-179): one of <c>ContactStatus.All</c>.</summary>
    public string Status { get; set; } = Domain.ContactStatus.Unhandled;
    /// <summary>UTC; set only while the message is resolved.</summary>
    public DateTime? ResolvedAt { get; set; }
}

internal sealed class SiteRatingEntity
{
    public int Id { get; set; }
    public int Rating { get; set; }
    public string? Comment { get; set; }
    public string? Ip { get; set; }
    public DateTime? CreatedAt { get; set; }
    public bool Published { get; set; }

    /// <summary>BUG-36: the browser's random id for this rating; unique, null when none was sent.</summary>
    public string? SubmissionId { get; set; }
}

internal sealed class PasswordResetEntity
{
    public int Id { get; set; }
    public string Email { get; set; } = "";
    public string OtpHash { get; set; } = "";
    public DateTime OtpExpiresAt { get; set; }
    public int Attempts { get; set; }
    public DateTime? VerifiedAt { get; set; }
    public string? ResetTokenHash { get; set; }
    public DateTime? ResetExpiresAt { get; set; }
    public DateTime? UsedAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

internal sealed class AdminAuditEntity
{
    public int Id { get; set; }
    public int AdminId { get; set; }
    public string Action { get; set; } = "";
    public string TargetType { get; set; } = "";
    public int? TargetId { get; set; }
    public string? TargetLabel { get; set; }
    public string? Details { get; set; }
    public DateTime CreatedAt { get; set; }
}

internal sealed class MessageEntity
{
    public int Id { get; set; }
    public int ApplicationId { get; set; }
    public int EmployerId { get; set; }
    public int SenderId { get; set; }
    public string Body { get; set; } = "";
    public DateTime SentAt { get; set; }
    public bool Seen { get; set; }
}

internal sealed class SavedJobListEntity
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Name { get; set; } = "";
}

internal sealed class JobReportEntity
{
    public int Id { get; set; }
    public int JobId { get; set; }
    public int UserId { get; set; }
    public string Reason { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime? ResolvedAt { get; set; }
}

internal sealed class NotificationEntity
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Kind { get; set; } = "";
    public string? Subject { get; set; }
    public string? Detail { get; set; }
    public int? RefId { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? ReadAt { get; set; }
}

internal sealed class InterviewEntity
{
    public int ApplicationId { get; set; }
    public int EmployerId { get; set; }
    public DateTime StartsAt { get; set; }
    public string TimeZone { get; set; } = "";
    public int DurationMinutes { get; set; }
    public string Details { get; set; } = "";
    public string Status { get; set; } = "";
    public int Revision { get; set; }
}

internal sealed class PushSubscriptionEntity
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string SessionId { get; set; } = "";
    public string EndpointHash { get; set; } = "";
    public string Endpoint { get; set; } = "";
    public string P256dh { get; set; } = "";
    public string Auth { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}

internal sealed class SavedSearchEntity
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Label { get; set; } = "";
    public string Query { get; set; } = "";
    public bool Alerts { get; set; }
}

internal sealed class SavedSearchJobEntity
{
    public int SearchId { get; set; }
    public int JobId { get; set; }
}

// backend/db/031 (FEAT-18).
internal sealed class UserTotpEntity
{
    public int UserId { get; set; }
    public string Secret { get; set; } = "";
    public DateTime? EnabledAt { get; set; }
    public long LastStep { get; set; }
    public int FailedAttempts { get; set; }
    public DateTime? LockedUntil { get; set; }
    public DateTime CreatedAt { get; set; }
}

internal sealed class RecoveryCodeEntity
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string CodeHash { get; set; } = "";
    public DateTime? UsedAt { get; set; }
}

internal sealed class ExternalLoginEntity
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Provider { get; set; } = "";
    public byte[] Subject { get; set; } = [];
    public DateTime CreatedAt { get; set; }
}
