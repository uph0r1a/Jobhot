using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

/// <summary>
/// PRAC-22: column types, defaults and the legacy columns no entity reads, so that the first EF migration creates the same tables as
/// backend/db. Applied at design time only (dotnet ef): the running application's model is not changed. Written from the database;
/// backend/tests/schema_check.py (section 9) fails when a column is missing here or has another type or collation. Every text column names
/// its collation (NEW-45), so what a migration creates never depends on the server's or the database's default.
/// </summary>
internal static class SchemaColumns
{
    public static void Apply(ModelBuilder modelBuilder)
    {
        modelBuilder.UseCollation("utf8mb4_unicode_ci");

        modelBuilder.Entity<AdminAuditEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.AdminId).HasColumnType("int(11)");
            e.Property(x => x.Action).HasColumnType("varchar(50)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.TargetType).HasColumnType("varchar(30)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.TargetId).HasColumnType("int(11)");
            e.Property(x => x.TargetLabel).HasColumnType("varchar(255)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Details).HasColumnType("varchar(1000)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<ApplicationEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.JobId).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Status).HasColumnType("varchar(20)").UseCollation("utf8mb4_unicode_ci").HasDefaultValueSql("'new'").ValueGeneratedNever();
            e.Property(x => x.AppliedAt).HasColumnType("datetime");
            e.Property(x => x.CvFileId).HasColumnType("int(11)");
            e.Property(x => x.CoverLetter).HasColumnType("varchar(2000)").UseCollation("utf8mb4_unicode_ci");
        });

        modelBuilder.Entity<ApplicationEventEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.ApplicationId).HasColumnType("int(11)");
            e.Property(x => x.Status).HasColumnType("varchar(20)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
            e.Property(x => x.SeenAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<ApplicationNoteEntity>(e =>
        {
            e.Property(x => x.ApplicationId).HasColumnType("int(11)");
            e.Property(x => x.EmployerId).HasColumnType("int(11)");
            e.Property(x => x.Note).HasColumnType("varchar(2000)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.UpdatedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<BillingFeatureEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.OrderId).HasColumnType("char(36)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Seq).HasColumnType("int(11)");
            e.Property(x => x.JobId).HasColumnType("int(11)");
            e.Property(x => x.ExpiresAt).HasColumnType("datetime(6)");
            e.Property(x => x.CreatedAt).HasColumnType("datetime(6)");
        });

        modelBuilder.Entity<BillingOrderEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("char(36)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Plan).HasColumnType("varchar(20)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Months).HasColumnType("tinyint(3) unsigned");
            e.Property(x => x.Amount).HasColumnType("bigint(20)");
            e.Property(x => x.SessionId).HasColumnType("varchar(255)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.PaidAt).HasColumnType("datetime(6)");
            e.Property(x => x.ExpiresAt).HasColumnType("datetime(6)");
            e.Property(x => x.CreatedAt).HasColumnType("datetime(6)");
        });

        modelBuilder.Entity<CategoryEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.Name).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Icon).HasColumnType("varchar(32)").UseCollation("utf8mb4_unicode_ci").HasDefaultValueSql("'folder'").ValueGeneratedNever();
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<CompanyFollowEntity>(e =>
        {
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.EmployerId).HasColumnType("int(11)");
            e.Property(x => x.CreatedAt).HasColumnType("datetime").HasDefaultValueSql("utc_timestamp()").ValueGeneratedNever();
        });

        modelBuilder.Entity<ContactMessageEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.Name).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Email).HasColumnType("varchar(254)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Message).HasColumnType("text").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Ip).HasColumnType("varchar(45)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
            e.Property(x => x.NotifiedAt).HasColumnType("datetime");
            e.Property(x => x.Status).HasColumnType("varchar(12)").UseCollation("utf8mb4_unicode_ci").HasDefaultValueSql("'unhandled'").ValueGeneratedNever();
            e.Property(x => x.ResolvedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<EmailChangeEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Email).HasColumnType("varchar(254)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.TokenHash).HasColumnType("char(64)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CreatedAt).HasColumnType("datetime").HasDefaultValueSql("utc_timestamp()").ValueGeneratedNever();
            e.Property(x => x.ExpiresAt).HasColumnType("datetime");
            e.Property(x => x.VerifiedAt).HasColumnType("datetime");
            e.Property(x => x.Attempts).HasColumnType("int(11)").HasDefaultValueSql("0").ValueGeneratedNever();
        });

        modelBuilder.Entity<EmployerEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Name).HasColumnType("varchar(200)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Industry).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Website).HasColumnType("varchar(255)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CompanySize).HasColumnType("varchar(50)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Address).HasColumnType("varchar(200)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Phone).HasColumnType("varchar(20)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Description).HasColumnType("text").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.LogoFileId).HasColumnType("int(11)");
            e.Property(x => x.CreatedAt).HasColumnType("datetime").HasDefaultValueSql("utc_timestamp()").ValueGeneratedNever();
            e.Property(x => x.UpdatedAt).HasColumnType("datetime").HasDefaultValueSql("utc_timestamp()").ValueGeneratedNever();
            e.Property(x => x.TaxCode).HasColumnType("varchar(14)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.VerifiedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<ExternalLoginEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Provider).HasColumnType("varchar(20)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Subject).HasColumnType("varbinary(190)");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<InterviewEntity>(e =>
        {
            e.Property(x => x.ApplicationId).HasColumnType("int(11)");
            e.Property(x => x.EmployerId).HasColumnType("int(11)");
            e.Property(x => x.StartsAt).HasColumnType("datetime");
            e.Property(x => x.TimeZone).HasColumnType("varchar(64)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.DurationMinutes).HasColumnType("int(11)");
            e.Property(x => x.Details).HasColumnType("varchar(1000)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Status).HasColumnType("varchar(16)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Revision).HasColumnType("int(11)");
        });

        modelBuilder.Entity<JobEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.CategoryId).HasColumnType("int(11)");
            e.Property(x => x.Title).HasColumnType("varchar(200)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Company).HasColumnType("varchar(200)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Logo).HasColumnType("varchar(500)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Location).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.WorkType).HasColumnType("varchar(50)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Level).HasColumnType("varchar(50)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Salary).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.SalaryMin).HasColumnType("bigint(20) unsigned");
            e.Property(x => x.SalaryMax).HasColumnType("bigint(20) unsigned");
            e.Property(x => x.SalaryCurrency).HasColumnType("char(3)").UseCollation("utf8mb4_unicode_ci").HasDefaultValueSql("'VND'").ValueGeneratedNever();
            e.Property(x => x.SalaryNegotiable).HasColumnType("tinyint(1)").HasDefaultValueSql("0").ValueGeneratedNever();
            e.Property(x => x.Description).HasColumnType("text").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Requirements).HasColumnType("text").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Benefits).HasColumnType("text").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Responsibilities).HasColumnType("text").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Quantity).HasColumnType("int(11)");
            e.Property(x => x.Gender).HasColumnType("varchar(50)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Experience).HasColumnType("varchar(50)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CompanyWebsite).HasColumnType("varchar(300)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CompanySize).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CompanyField).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CompanyAddress).HasColumnType("varchar(255)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CompanyDescription).HasColumnType("text").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Applicants).HasColumnType("int(11)").HasDefaultValueSql("0").ValueGeneratedNever();
            e.Property(x => x.Deadline).HasColumnType("date");
            e.Property(x => x.Status).HasColumnType("enum('pending','active','closed','rejected')").UseCollation("utf8mb4_unicode_ci").HasDefaultValueSql("'pending'").ValueGeneratedNever();
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
            e.Property(x => x.CompanyId).HasColumnType("int(11)");
            e.Property(x => x.DeletedAt).HasColumnType("datetime");
            e.Property(x => x.WorkMode).HasColumnType("varchar(10)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.RejectReason).HasColumnType("varchar(500)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.ScreeningFlags).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.RowVersion).HasColumnType("char(32)").UseCollation("utf8mb4_unicode_ci").HasComputedColumnSql("md5(concat_ws(convert(char(31) using utf8mb4),coalesce(`title`,''),coalesce(`company`,''),coalesce(`location`,''),coalesce(`salary`,''),coalesce(`status`,''),coalesce(`description`,''),coalesce(`requirements`,''),coalesce(`benefits`,''),coalesce(`responsibilities`,''),coalesce(`work_type`,''),coalesce(`level`,''),coalesce(`category_id`,''),coalesce(`deadline`,'')))", stored: false);
            e.Property(x => x.RequiresCv).HasColumnType("tinyint(1)").HasDefaultValueSql("0").ValueGeneratedNever();
        });

        modelBuilder.Entity<JobReportEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.JobId).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Reason).HasColumnType("varchar(500)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
            e.Property(x => x.ResolvedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<MessageEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.ApplicationId).HasColumnType("int(11)");
            e.Property(x => x.EmployerId).HasColumnType("int(11)");
            e.Property(x => x.SenderId).HasColumnType("int(11)");
            e.Property(x => x.Body).HasColumnType("varchar(2000)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.SentAt).HasColumnType("datetime(6)");
            e.Property(x => x.Seen).HasColumnType("tinyint(1)").HasDefaultValueSql("0").ValueGeneratedNever();
        });

        modelBuilder.Entity<NotificationEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Kind).HasColumnType("varchar(32)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Subject).HasColumnType("varchar(255)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Detail).HasColumnType("varchar(500)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.RefId).HasColumnType("int(11)");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
            e.Property(x => x.ReadAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<PasswordResetEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.Email).HasColumnType("varchar(254)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.OtpHash).HasColumnType("char(64)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.OtpExpiresAt).HasColumnType("datetime");
            e.Property(x => x.Attempts).HasColumnType("int(11)").HasDefaultValueSql("0").ValueGeneratedNever();
            e.Property(x => x.VerifiedAt).HasColumnType("datetime");
            e.Property(x => x.ResetTokenHash).HasColumnType("char(64)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.ResetExpiresAt).HasColumnType("datetime");
            e.Property(x => x.UsedAt).HasColumnType("datetime");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<PushSubscriptionEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.SessionId).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.EndpointHash).HasColumnType("char(64)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Endpoint).HasColumnType("varchar(1000)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.P256dh).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Auth).HasColumnType("varchar(40)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<RecoveryCodeEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.CodeHash).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.UsedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<ReminderPreferenceEntity>(e =>
        {
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Deadlines).HasColumnType("tinyint(1)").HasDefaultValueSql("1").ValueGeneratedNever();
            e.Property(x => x.StaleApplications).HasColumnType("tinyint(1)").HasDefaultValueSql("1").ValueGeneratedNever();
        });

        modelBuilder.Entity<ReminderSentEntity>(e =>
        {
            e.Property(x => x.Kind).HasColumnType("varchar(32)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.RefId).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Bucket).HasColumnType("int(11)");
            e.Property(x => x.SentAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<SavedJobEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.JobId).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.SavedAt).HasColumnType("datetime");
            e.Property(x => x.ListId).HasColumnType("int(11)");
        });

        modelBuilder.Entity<SavedJobListEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Name).HasColumnType("varchar(50)").UseCollation("utf8mb4_unicode_ci");
        });

        modelBuilder.Entity<SavedSearchEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Label).HasColumnType("varchar(200)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Query).HasColumnType("varchar(500)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Alerts).HasColumnType("tinyint(1)").HasDefaultValueSql("0").ValueGeneratedNever();
            e.Property<DateTime>("CreatedAt").HasColumnName("created_at").HasColumnType("datetime").HasDefaultValueSql("utc_timestamp()").ValueGeneratedNever();
        });

        modelBuilder.Entity<SavedSearchJobEntity>(e =>
        {
            e.Property(x => x.SearchId).HasColumnType("int(11)");
            e.Property(x => x.JobId).HasColumnType("int(11)");
        });

        modelBuilder.Entity<SeekerContactEntity>(e =>
        {
            e.Property(x => x.EmployerId).HasColumnType("int(11)");
            e.Property(x => x.SeekerId).HasColumnType("int(11)");
            e.Property(x => x.SentAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<SeekerOpenEntity>(e =>
        {
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.OpenedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<SessionEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("bigint(20) unsigned");
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.FamilyId).HasColumnType("char(32)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.TokenHash).HasColumnType("char(64)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CreatedAt).HasColumnType("datetime").HasDefaultValueSql("utc_timestamp()").ValueGeneratedNever();
            e.Property(x => x.ExpiresAt).HasColumnType("datetime");
            e.Property(x => x.RevokedAt).HasColumnType("datetime");
            e.Property<long?>("ReplacedById").HasColumnName("replaced_by_id").HasColumnType("bigint(20) unsigned");
            e.Property(x => x.UserAgent).HasColumnType("varchar(200)").UseCollation("utf8mb4_unicode_ci").HasDefaultValueSql("''").ValueGeneratedNever();
        });

        modelBuilder.Entity<SiteRatingEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.Rating).HasColumnType("tinyint(4)");
            e.Property(x => x.Comment).HasColumnType("text").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Ip).HasColumnType("varchar(45)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
            e.Property(x => x.Published).HasColumnType("tinyint(1)").HasDefaultValueSql("0").ValueGeneratedNever();
            e.Property(x => x.SubmissionId).HasColumnType("char(36)").UseCollation("utf8mb4_unicode_ci");
        });

        modelBuilder.Entity<StoredFileEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.OwnerUserId).HasColumnType("int(11)");
            e.Property(x => x.Kind).HasColumnType("varchar(20)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.StorageKey).HasColumnType("varchar(120)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.OriginalName).HasColumnType("varchar(255)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.ContentType).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.SizeBytes).HasColumnType("bigint(20) unsigned");
            e.Property(x => x.Sha256).HasColumnType("char(64)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
            e.Property(x => x.DeletedAt).HasColumnType("datetime");
        });

        modelBuilder.Entity<UserEntity>(e =>
        {
            e.Property(x => x.Id).HasColumnType("int(11)");
            e.Property(x => x.FullName).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Email).HasColumnType("varchar(254)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.PasswordHash).HasColumnType("varchar(255)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Role).HasColumnType("enum('user','employer','admin')").UseCollation("utf8mb4_unicode_ci").HasDefaultValueSql("'user'").ValueGeneratedNever();
            e.Property(x => x.Status).HasColumnType("enum('active','suspended')").UseCollation("utf8mb4_unicode_ci").HasDefaultValueSql("'active'").ValueGeneratedNever();
            e.Property(x => x.Industry).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Phone).HasColumnType("varchar(20)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Dob).HasColumnType("date");
            e.Property(x => x.Gender).HasColumnType("varchar(20)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Address).HasColumnType("varchar(200)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Position).HasColumnType("varchar(100)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Experience).HasColumnType("varchar(50)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Skills).HasColumnType("text").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Bio).HasColumnType("text").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.Education).HasColumnType("varchar(255)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
            e.Property(x => x.PasswordChangedAt).HasColumnType("datetime");
            e.Property(x => x.EmailVerifiedAt).HasColumnType("datetime");
            e.Property(x => x.DeletedAt).HasColumnType("datetime");
            e.Property(x => x.AvatarFileId).HasColumnType("int(11)");
            e.Property(x => x.CvFileId).HasColumnType("int(11)");
            e.Property(x => x.ConsentVersion).HasColumnType("varchar(20)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.ConsentAt).HasColumnType("datetime");
            e.Property(x => x.RowVersion).HasColumnType("char(32)").UseCollation("utf8mb4_unicode_ci").HasComputedColumnSql("md5(concat_ws(convert(char(31) using utf8mb4),coalesce(`full_name`,''),coalesce(`email`,''),coalesce(`role`,''),coalesce(`status`,'')))", stored: false);
            e.Property(x => x.EmailVerificationRequired).HasColumnType("tinyint(1)").HasDefaultValueSql("0").ValueGeneratedNever();
            e.Property(x => x.Language).HasColumnType("varchar(2)").UseCollation("utf8mb4_unicode_ci");
        });

        modelBuilder.Entity<UserTotpEntity>(e =>
        {
            e.Property(x => x.UserId).HasColumnType("int(11)");
            e.Property(x => x.Secret).HasColumnType("varchar(500)").UseCollation("utf8mb4_unicode_ci");
            e.Property(x => x.EnabledAt).HasColumnType("datetime");
            e.Property(x => x.LastStep).HasColumnType("bigint(20)").HasDefaultValueSql("0").ValueGeneratedNever();
            e.Property(x => x.FailedAttempts).HasColumnType("int(11)").HasDefaultValueSql("0").ValueGeneratedNever();
            e.Property(x => x.LockedUntil).HasColumnType("datetime");
            e.Property(x => x.CreatedAt).HasColumnType("datetime");
        });
    }
}
