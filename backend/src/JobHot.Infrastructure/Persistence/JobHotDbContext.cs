using System.Text;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace JobHot.Infrastructure.Persistence;

/// <summary>
/// Maps the MariaDB schema: the legacy tables from <c>backend/db/seed/jobhot.sql</c> plus the forward-only patches in <c>backend/db/*.sql</c>
/// (MIG-03: <c>004_schema_redesign.sql</c>). <c>backend/tests/schema_check.py</c> checks every property below against the real columns.
/// EF migrations replace the patches once <c>dotnet ef</c> can run (ADR 0008).
/// </summary>
internal sealed class JobHotDbContext(DbContextOptions<JobHotDbContext> options) : DbContext(options)
{
    public DbSet<ApplicationNoteEntity> ApplicationNotes => Set<ApplicationNoteEntity>();
    public DbSet<ApplicationEventEntity> ApplicationEvents => Set<ApplicationEventEntity>();
    public DbSet<UserEntity> Users => Set<UserEntity>();
    public DbSet<EmployerEntity> Employers => Set<EmployerEntity>();
    public DbSet<StoredFileEntity> StoredFiles => Set<StoredFileEntity>();
    public DbSet<CategoryEntity> Categories => Set<CategoryEntity>();
    public DbSet<JobEntity> Jobs => Set<JobEntity>();
    public DbSet<ApplicationEntity> Applications => Set<ApplicationEntity>();
    public DbSet<MessageEntity> Messages => Set<MessageEntity>();
    public DbSet<SavedJobListEntity> SavedJobLists => Set<SavedJobListEntity>();
    public DbSet<JobReportEntity> JobReports => Set<JobReportEntity>();
    public DbSet<InterviewEntity> Interviews => Set<InterviewEntity>();
    public DbSet<NotificationEntity> Notifications => Set<NotificationEntity>();
    public DbSet<BillingOrderEntity> BillingOrders => Set<BillingOrderEntity>();
    public DbSet<BillingFeatureEntity> BillingFeatures => Set<BillingFeatureEntity>();
    public DbSet<SessionEntity> Sessions => Set<SessionEntity>();
    public DbSet<EmailChangeEntity> EmailChanges => Set<EmailChangeEntity>();
    public DbSet<SavedJobEntity> SavedJobs => Set<SavedJobEntity>();
    public DbSet<SeekerOpenEntity> SeekersOpen => Set<SeekerOpenEntity>();
    public DbSet<SeekerContactEntity> SeekerContacts => Set<SeekerContactEntity>();
    public DbSet<ReminderPreferenceEntity> ReminderPreferences => Set<ReminderPreferenceEntity>();
    public DbSet<ReminderSentEntity> RemindersSent => Set<ReminderSentEntity>();
    public DbSet<UserTotpEntity> Totp => Set<UserTotpEntity>();
    public DbSet<RecoveryCodeEntity> RecoveryCodes => Set<RecoveryCodeEntity>();
    public DbSet<ExternalLoginEntity> ExternalLogins => Set<ExternalLoginEntity>();
    public DbSet<PushSubscriptionEntity> PushSubscriptions => Set<PushSubscriptionEntity>();
    public DbSet<SavedSearchEntity> SavedSearches => Set<SavedSearchEntity>();
    public DbSet<SavedSearchJobEntity> SavedSearchJobs => Set<SavedSearchJobEntity>();
    public DbSet<CompanyFollowEntity> CompanyFollows => Set<CompanyFollowEntity>();
    public DbSet<ContactMessageEntity> ContactMessages => Set<ContactMessageEntity>();
    public DbSet<SiteRatingEntity> SiteRatings => Set<SiteRatingEntity>();
    public DbSet<PasswordResetEntity> PasswordResets => Set<PasswordResetEntity>();
    public DbSet<AdminAuditEntity> AdminAudit => Set<AdminAuditEntity>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        // backend/db/031 (FEAT-18).
        modelBuilder.Entity<UserTotpEntity>(e =>
        {
            e.ToTable("user_totp");
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).ValueGeneratedNever();
        });
        modelBuilder.Entity<RecoveryCodeEntity>(e =>
        {
            e.ToTable("user_recovery_codes");
            e.HasKey(x => x.Id);
        });
        modelBuilder.Entity<ExternalLoginEntity>(e =>
        {
            e.ToTable("external_logins");
            e.HasKey(x => x.Id);
        });

        modelBuilder.Entity<UserEntity>().Property(x => x.RowVersion).HasColumnName("row_version").ValueGeneratedOnAddOrUpdate();
        modelBuilder.Entity<JobEntity>().Property(x => x.RowVersion).HasColumnName("row_version").ValueGeneratedOnAddOrUpdate();

        modelBuilder.Entity<UserEntity>(e =>
        {
            e.ToTable("users");
            e.HasKey(x => x.Id);
            e.Property(x => x.PasswordHash).HasColumnName("password");
            e.Property(x => x.Role).HasConversion(new ValueConverter<UserRole, string>(v => v.ToDb(), v => DbEnum.ParseUserRole(v)));
            e.Property(x => x.Status).HasConversion(new ValueConverter<UserStatus, string>(v => v.ToDb(), v => DbEnum.ParseUserStatus(v)));
            e.Property(x => x.CreatedAt).HasDefaultValueSql("utc_timestamp()");
            e.HasOne(x => x.Employer).WithOne(x => x.User).HasForeignKey<EmployerEntity>(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.CvFile).WithMany().HasForeignKey(x => x.CvFileId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne(x => x.AvatarFile).WithMany().HasForeignKey(x => x.AvatarFileId).OnDelete(DeleteBehavior.SetNull);
        });

        // Created by backend/db/004_schema_redesign.sql. Metadata only; the bytes are behind IFileStorage.
        modelBuilder.Entity<StoredFileEntity>(e =>
        {
            e.ToTable("stored_files");
            e.HasKey(x => x.Id);
            e.HasIndex(x => x.StorageKey).IsUnique().HasDatabaseName("uq_stored_files_key");
            e.Property(x => x.CreatedAt).HasDefaultValueSql("utc_timestamp()");
        });

        // Created by backend/db/004_schema_redesign.sql. Both times are UTC and written by the application.
        modelBuilder.Entity<EmployerEntity>(e =>
        {
            e.ToTable("employers");
            e.HasKey(x => x.Id);
            e.HasIndex(x => x.UserId).IsUnique().HasDatabaseName("uq_employers_user");
        });

        modelBuilder.Entity<CategoryEntity>(e =>
        {
            e.ToTable("categories");
            e.HasKey(x => x.Id);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("utc_timestamp()");
            e.HasMany(x => x.Jobs).WithOne(x => x.Category).HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<JobEntity>(e =>
        {
            e.ToTable("jobs");
            e.HasKey(x => x.Id);
            e.Property(x => x.Status).HasConversion(new ValueConverter<JobStatus, string>(v => v.ToDb(), v => DbEnum.ParseJobStatus(v)));
            e.HasOne(x => x.Employer).WithMany().HasForeignKey(x => x.CompanyId).OnDelete(DeleteBehavior.SetNull);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("utc_timestamp()");
        });

        modelBuilder.Entity<MessageEntity>(e =>
        {
            e.ToTable("application_messages");
            e.HasKey(x => x.Id);
        });

        modelBuilder.Entity<SavedJobListEntity>(e =>
        {
            e.ToTable("saved_job_lists");
            e.HasKey(x => x.Id);
        });

        modelBuilder.Entity<JobReportEntity>(e =>
        {
            e.ToTable("job_reports");
            e.HasKey(x => x.Id);
        });

        modelBuilder.Entity<ReminderPreferenceEntity>(e =>
        {
            e.ToTable("reminder_preferences");
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).ValueGeneratedNever();
        });
        modelBuilder.Entity<ReminderSentEntity>(e =>
        {
            e.ToTable("reminders_sent");
            e.HasKey(x => new { x.Kind, x.RefId, x.UserId, x.Bucket });
        });

        modelBuilder.Entity<SeekerOpenEntity>(e =>
        {
            e.ToTable("seeker_open");
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).ValueGeneratedNever();
        });
        modelBuilder.Entity<SeekerContactEntity>(e =>
        {
            e.ToTable("seeker_contacts");
            e.HasKey(x => new { x.EmployerId, x.SeekerId });
        });

        modelBuilder.Entity<NotificationEntity>(e =>
        {
            e.ToTable("notifications");
            e.HasKey(x => x.Id);
        });

        modelBuilder.Entity<InterviewEntity>(e =>
        {
            e.ToTable("application_interviews");
            e.HasKey(x => x.ApplicationId);
            e.Property(x => x.ApplicationId).ValueGeneratedNever();
        });

        modelBuilder.Entity<BillingOrderEntity>(e =>
        {
            e.ToTable("billing_orders");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasMaxLength(36).IsFixedLength();
        });

        modelBuilder.Entity<BillingFeatureEntity>(e =>
        {
            e.ToTable("billing_features");
            e.HasKey(x => x.Id);
            e.Property(x => x.OrderId).HasMaxLength(36).IsFixedLength();
        });

        modelBuilder.Entity<ApplicationNoteEntity>(e =>
        {
            e.ToTable("application_notes");
            e.HasKey(n => n.ApplicationId);
            e.Property(n => n.ApplicationId).HasColumnName("application_id").ValueGeneratedNever();
            e.Property(n => n.EmployerId).HasColumnName("employer_id");
            e.Property(n => n.Note).HasColumnName("note");
            e.Property(n => n.UpdatedAt).HasColumnName("updated_at");
        });
        modelBuilder.Entity<ApplicationEventEntity>(e =>
        {
            e.ToTable("application_events");
            e.HasKey(x => x.Id);
        });

        modelBuilder.Entity<ApplicationEntity>(e =>
        {
            e.ToTable("applications");
            e.HasKey(x => x.Id);
            e.Property(x => x.Status).HasConversion(new ValueConverter<ApplicationStatus, string>(v => v.ToDb(), v => DbEnum.ParseApplicationStatus(v)));
            e.Property(x => x.AppliedAt).HasDefaultValueSql("utc_timestamp()");
            e.HasOne(x => x.Job).WithMany().HasForeignKey(x => x.JobId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.CvFile).WithMany().HasForeignKey(x => x.CvFileId).OnDelete(DeleteBehavior.SetNull);
            e.HasIndex(x => new { x.JobId, x.UserId }).IsUnique().HasDatabaseName("uq_application");
        });

        modelBuilder.Entity<CompanyFollowEntity>(e =>
        {
            e.ToTable("company_follows");
            e.HasKey(x => new { x.UserId, x.EmployerId });
        });

        modelBuilder.Entity<PushSubscriptionEntity>(e =>
        {
            e.ToTable("push_subscriptions");
            e.HasKey(x => x.Id);
            e.HasIndex(x => x.EndpointHash).IsUnique().HasDatabaseName("uq_push_endpoint");
        });

        modelBuilder.Entity<SavedSearchEntity>(e =>
        {
            e.ToTable("saved_searches");
            e.HasKey(x => x.Id);
            e.Property(x => x.Label).HasMaxLength(200);
            e.Property(x => x.Query).HasMaxLength(500);
            e.HasIndex(x => new { x.UserId, x.Query }).IsUnique().HasDatabaseName("uq_saved_search");
        });

        modelBuilder.Entity<SavedSearchJobEntity>(e =>
        {
            e.ToTable("saved_search_jobs");
            e.HasKey(x => new { x.SearchId, x.JobId });
        });

        // backend/db/004 + 013 (FEAT-06).
        modelBuilder.Entity<SessionEntity>(e =>
        {
            e.ToTable("refresh_tokens");
            e.HasKey(x => x.Id);
        });
        modelBuilder.Entity<EmailChangeEntity>(e =>
        {
            e.ToTable("email_verifications");
            e.HasKey(x => x.Id);
        });

        modelBuilder.Entity<SavedJobEntity>(e =>
        {
            e.ToTable("saved_jobs");
            e.HasKey(x => x.Id);
            e.Property(x => x.SavedAt).HasDefaultValueSql("utc_timestamp()");
            e.HasOne(x => x.Job).WithMany().HasForeignKey(x => x.JobId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.JobId, x.UserId }).IsUnique().HasDatabaseName("uq_saved");
        });

        modelBuilder.Entity<ContactMessageEntity>(e =>
        {
            e.ToTable("contact_messages");
            e.HasKey(x => x.Id);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("utc_timestamp()");
        });

        modelBuilder.Entity<SiteRatingEntity>(e =>
        {
            e.ToTable("site_ratings");
            e.HasKey(x => x.Id);
            e.HasIndex(x => x.SubmissionId).IsUnique().HasDatabaseName("uq_site_ratings_submission");
            e.Property(x => x.CreatedAt).HasDefaultValueSql("utc_timestamp()");
        });

        // Created by backend/db/002_password_resets.sql. Times are UTC and are always supplied by the application.
        modelBuilder.Entity<PasswordResetEntity>(e =>
        {
            e.ToTable("password_resets");
            e.HasKey(x => x.Id);
        });

        // Created by backend/db/003_session_revocation_and_audit.sql. Append-only: no code path updates or deletes a row.
        modelBuilder.Entity<AdminAuditEntity>(e =>
        {
            e.ToTable("admin_audit_log");
            e.HasKey(x => x.Id);
        });

        SchemaConstraints.Apply(modelBuilder); // PRAC-22

        // Legacy columns are snake_case. Applied last so an explicit HasColumnName above (e.g. "password") wins.
        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            foreach (var property in entityType.GetProperties())
            {
                if (property.GetColumnName() == property.Name) property.SetColumnName(ToSnakeCase(property.Name));
            }
        }

        // PRAC-22: what only a migration needs.
        if (EF.IsDesignTime) SchemaColumns.Apply(modelBuilder);
    }

    internal static string ToSnakeCase(string name)
    {
        var builder = new StringBuilder(name.Length + 4);
        for (var i = 0; i < name.Length; i++)
        {
            var c = name[i];
            if (char.IsUpper(c) && i > 0) builder.Append('_');
            builder.Append(char.ToLowerInvariant(c));
        }

        return builder.ToString();
    }
}
