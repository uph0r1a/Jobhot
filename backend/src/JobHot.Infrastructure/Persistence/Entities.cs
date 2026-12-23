using JobHot.Domain;

namespace JobHot.Infrastructure.Persistence;

// Persistence models for the MariaDB schema (legacy tables + backend/db/*.sql patches). They never leave this assembly: repositories project them to Domain records.

internal sealed class UserEntity
{
    public int Id { get; set; }
    public string FullName { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public UserRole Role { get; set; }
    public UserStatus Status { get; set; }
    /// <summary>UTC, whole seconds. Tokens issued before it are refused (SEC-16). Created by backend/db/003_session_revocation_and_audit.sql.</summary>
    public DateTime? PasswordChangedAt { get; set; }
    public string? Avatar { get; set; }
    public string? Company { get; set; }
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
    public string? CvData { get; set; }
    public string? CvName { get; set; }
    public string? Website { get; set; }
    public string? CompanySize { get; set; }
    /// <summary>The terms/privacy version the account agreed to at sign-up, and when (UTC). NULL for accounts that predate it or were created by the admin CLI. backend/db/006_consent_record.sql.</summary>
    public string? ConsentVersion { get; set; }
    public DateTime? ConsentAt { get; set; }
    public DateTime? CreatedAt { get; set; }
    /// <summary>Soft delete (patch 004): a deleted account cannot sign in, is not listed, and keeps its e-mail address reserved.</summary>
    public DateTime? DeletedAt { get; set; }
    /// <summary>The current CV / avatar file (patch 004). The legacy <c>CvData</c>/<c>Avatar</c> columns are only read for rows that have no file yet.</summary>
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

internal sealed class EmployerEntity
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string? Name { get; set; }
    public string? Industry { get; set; }
    public string? Website { get; set; }
    public string? CompanySize { get; set; }
    public string? Address { get; set; }
    public string? Phone { get; set; }
    public string? Description { get; set; }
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
    public int Id { get; set; }
    /// <summary>Owner of the posting (patch 004). The legacy <c>employer_id</c> column is no longer read or written.</summary>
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
    public string? Gender { get; set; }
    public string? Experience { get; set; }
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
    public int? CvFileId { get; set; }
    public StoredFileEntity? CvFile { get; set; }
    public JobEntity Job { get; set; } = null!;
    public UserEntity User { get; set; } = null!;
}

internal sealed class SavedJobEntity
{
    public int Id { get; set; }
    public int JobId { get; set; }
    public int UserId { get; set; }
    public DateTime? SavedAt { get; set; }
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
}

internal sealed class SiteRatingEntity
{
    public int Id { get; set; }
    public int Rating { get; set; }
    public string? Comment { get; set; }
    public string? Ip { get; set; }
    public DateTime? CreatedAt { get; set; }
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
