using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

/// <summary>
/// PRAC-22: every index, foreign key and check constraint of the database, so that the first EF migration describes the real schema.
/// Written from the schema that the seed and backend/db/*.sql build; backend/tests/schema_check.py fails when the two differ. Until the
/// migrations exist, a new patch that adds one of these also adds its line here.
/// </summary>
internal static class SchemaConstraints
{
    public static void Apply(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AdminAuditEntity>(e =>
        {
            e.HasIndex(x => new { x.Action, x.Id }).HasDatabaseName("idx_audit_action");
            e.HasIndex(x => new { x.AdminId, x.Id }).HasDatabaseName("idx_audit_admin");
        });

        modelBuilder.Entity<ApplicationEntity>(e =>
        {
            e.HasIndex(x => x.CvFileId).HasDatabaseName("fk_applications_cv_file");
            e.HasIndex(x => x.AppliedAt).HasDatabaseName("idx_applications_applied");
            e.HasIndex(x => new { x.JobId, x.Status }).HasDatabaseName("idx_applications_job_status");
            e.HasIndex(x => new { x.UserId, x.AppliedAt }).HasDatabaseName("idx_applications_user_applied");
            e.HasIndex(x => new { x.JobId, x.UserId }).IsUnique().HasDatabaseName("uq_application");
            e.HasOne(x => x.Job).WithMany().HasForeignKey(x => x.JobId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("applications_ibfk_1");
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("applications_ibfk_2");
            e.HasOne(x => x.CvFile).WithMany().HasForeignKey(x => x.CvFileId).OnDelete(DeleteBehavior.SetNull).HasConstraintName("fk_applications_cv_file");
            e.ToTable(t => t.HasCheckConstraint("chk_applications_status", "`status` in ('new','reviewing','shortlisted','interview','hired','rejected','withdrawn')"));
        });

        modelBuilder.Entity<ApplicationEventEntity>(e =>
        {
            e.HasIndex(x => x.ApplicationId).HasDatabaseName("ix_application_events_application");
            e.HasOne<ApplicationEntity>().WithMany().HasForeignKey(x => x.ApplicationId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_application_events_application");
        });

        modelBuilder.Entity<ApplicationNoteEntity>(e =>
        {
            e.HasIndex(x => x.EmployerId).HasDatabaseName("ix_application_notes_employer");
            e.HasOne<ApplicationEntity>().WithMany().HasForeignKey(x => x.ApplicationId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_application_notes_application");
        });

        modelBuilder.Entity<BillingFeatureEntity>(e =>
        {
            e.HasIndex(x => new { x.JobId, x.ExpiresAt }).HasDatabaseName("ix_billing_features_job");
            e.HasIndex(x => new { x.OrderId, x.Seq }).IsUnique().HasDatabaseName("uq_billing_features_seq");
            e.HasOne<JobEntity>().WithMany().HasForeignKey(x => x.JobId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_billing_features_job");
            e.HasOne<BillingOrderEntity>().WithMany().HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_billing_features_order");
        });

        modelBuilder.Entity<BillingOrderEntity>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.PaidAt }).HasDatabaseName("ix_billing_orders_user");
            e.HasIndex(x => x.SessionId).IsUnique().HasDatabaseName("uq_billing_orders_session");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_billing_orders_user");
            e.ToTable(t => t.HasCheckConstraint("ck_billing_orders_months", "`months` in (1,12)"));
            e.ToTable(t => t.HasCheckConstraint("ck_billing_orders_plan", "`plan` in ('Pro','Business')"));
        });

        modelBuilder.Entity<CategoryEntity>(e =>
        {
            e.HasIndex(x => x.Name).IsUnique().HasDatabaseName("name");
        });

        modelBuilder.Entity<CompanyFollowEntity>(e =>
        {
            e.HasIndex(x => x.EmployerId).HasDatabaseName("fk_company_follows_employer");
            e.HasOne<EmployerEntity>().WithMany().HasForeignKey(x => x.EmployerId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_company_follows_employer");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_company_follows_user");
        });

        modelBuilder.Entity<ContactMessageEntity>(e =>
        {
            e.HasIndex(x => new { x.Status, x.Id }).HasDatabaseName("idx_contact_messages_status");
            e.HasIndex(x => new { x.NotifiedAt, x.Id }).HasDatabaseName("idx_contact_unnotified");
        });

        modelBuilder.Entity<EmailChangeEntity>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.Id }).HasDatabaseName("idx_email_verifications_user");
            e.HasIndex(x => x.TokenHash).IsUnique().HasDatabaseName("uq_email_verifications_hash");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_email_verifications_user");
        });

        modelBuilder.Entity<EmployerEntity>(e =>
        {
            e.HasIndex(x => x.LogoFileId).HasDatabaseName("fk_employers_logo");
            e.HasIndex(x => x.Name).HasDatabaseName("idx_employers_name");
            e.HasIndex(x => x.UserId).IsUnique().HasDatabaseName("uq_employers_user");
            e.HasOne<StoredFileEntity>().WithMany().HasForeignKey(x => x.LogoFileId).OnDelete(DeleteBehavior.SetNull).HasConstraintName("fk_employers_logo");
            e.HasOne(x => x.User).WithOne(x => x.Employer).HasForeignKey<EmployerEntity>(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_employers_user");
        });

        modelBuilder.Entity<ExternalLoginEntity>(e =>
        {
            e.HasIndex(x => x.UserId).HasDatabaseName("idx_external_user");
            e.HasIndex(x => new { x.Provider, x.Subject }).IsUnique().HasDatabaseName("uq_external_identity");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_external_user");
        });

        modelBuilder.Entity<InterviewEntity>(e =>
        {
            e.HasIndex(x => x.EmployerId).HasDatabaseName("fk_application_interviews_employer");
            e.HasOne<ApplicationEntity>().WithMany().HasForeignKey(x => x.ApplicationId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_application_interviews_application");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.EmployerId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_application_interviews_employer");
        });

        modelBuilder.Entity<JobEntity>(e =>
        {
            e.HasIndex(x => new { x.CategoryId, x.Status, x.DeletedAt, x.CreatedAt }).HasDatabaseName("idx_jobs_category_newest");
            e.HasIndex(x => new { x.CategoryId, x.Status, x.DeletedAt }).HasDatabaseName("idx_jobs_category_status");
            e.HasIndex(x => new { x.CompanyId, x.Status }).HasDatabaseName("idx_jobs_company");
            e.HasIndex(x => new { x.Status, x.DeletedAt, x.CreatedAt, x.Id }).HasDatabaseName("idx_jobs_public_list");
            // NEW-108: covers the open-job counts.
            e.HasIndex(x => new { x.Status, x.DeletedAt, x.Deadline, x.Company }).HasDatabaseName("idx_jobs_open");
            e.HasOne(x => x.Employer).WithMany().HasForeignKey(x => x.CompanyId).OnDelete(DeleteBehavior.SetNull).HasConstraintName("fk_jobs_company");
            e.HasOne(x => x.Category).WithMany(x => x.Jobs).HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.SetNull).HasConstraintName("jobs_ibfk_2");
            e.ToTable(t => t.HasCheckConstraint("chk_jobs_salary_currency", "`salary_currency` in ('VND','USD')"));
            e.ToTable(t => t.HasCheckConstraint("chk_jobs_salary_range", "`salary_min` is null or `salary_max` is null or `salary_min` <= `salary_max`"));
        });

        modelBuilder.Entity<JobReportEntity>(e =>
        {
            e.HasIndex(x => x.UserId).HasDatabaseName("fk_job_reports_user");
            e.HasIndex(x => new { x.ResolvedAt, x.CreatedAt }).HasDatabaseName("idx_job_reports_open");
            e.HasIndex(x => new { x.JobId, x.UserId }).IsUnique().HasDatabaseName("uq_job_reports_job_user");
            e.HasOne<JobEntity>().WithMany().HasForeignKey(x => x.JobId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_job_reports_job");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_job_reports_user");
        });

        modelBuilder.Entity<MessageEntity>(e =>
        {
            e.HasIndex(x => x.EmployerId).HasDatabaseName("employer_id");
            e.HasIndex(x => new { x.ApplicationId, x.EmployerId, x.Id }).HasDatabaseName("ix_thread");
            e.HasIndex(x => x.SenderId).HasDatabaseName("sender_id");
            e.HasOne<ApplicationEntity>().WithMany().HasForeignKey(x => x.ApplicationId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("application_messages_ibfk_1");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.EmployerId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("application_messages_ibfk_2");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.SenderId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("application_messages_ibfk_3");
        });

        modelBuilder.Entity<NotificationEntity>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.ReadAt }).HasDatabaseName("ix_notifications_unread");
            e.HasIndex(x => new { x.UserId, x.Id }).HasDatabaseName("ix_notifications_user");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_notifications_user");
        });

        modelBuilder.Entity<PasswordResetEntity>(e =>
        {
            e.HasIndex(x => new { x.Email, x.Id }).HasDatabaseName("idx_password_resets_email");
            e.HasIndex(x => x.ResetTokenHash).IsUnique().HasDatabaseName("uq_password_resets_token");
        });

        modelBuilder.Entity<PushSubscriptionEntity>(e =>
        {
            e.HasIndex(x => x.UserId).HasDatabaseName("ix_push_user");
            e.HasIndex(x => x.EndpointHash).IsUnique().HasDatabaseName("uq_push_endpoint");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_push_user");
        });

        modelBuilder.Entity<RecoveryCodeEntity>(e =>
        {
            e.HasIndex(x => x.UserId).HasDatabaseName("idx_recovery_user");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_recovery_user");
        });

        modelBuilder.Entity<ReminderPreferenceEntity>(e =>
        {
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_reminder_preferences_user");
        });

        modelBuilder.Entity<ReminderSentEntity>(e =>
        {
            e.HasIndex(x => x.UserId).HasDatabaseName("fk_reminders_sent_user");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_reminders_sent_user");
        });

        modelBuilder.Entity<SavedJobEntity>(e =>
        {
            e.HasIndex(x => x.ListId).HasDatabaseName("fk_saved_jobs_list");
            e.HasIndex(x => new { x.JobId, x.UserId }).IsUnique().HasDatabaseName("uq_saved");
            e.HasIndex(x => x.UserId).HasDatabaseName("user_id");
            e.HasOne<SavedJobListEntity>().WithMany().HasForeignKey(x => x.ListId).OnDelete(DeleteBehavior.SetNull).HasConstraintName("fk_saved_jobs_list");
            e.HasOne(x => x.Job).WithMany().HasForeignKey(x => x.JobId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("saved_jobs_ibfk_1");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("saved_jobs_ibfk_2");
        });

        modelBuilder.Entity<SavedJobListEntity>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.Name }).IsUnique().HasDatabaseName("uq_saved_job_lists_name");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_saved_job_lists_user");
        });

        modelBuilder.Entity<SavedSearchEntity>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.Query }).IsUnique().HasDatabaseName("uq_saved_search");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_saved_search_user");
        });

        modelBuilder.Entity<SavedSearchJobEntity>(e =>
        {
            e.HasIndex(x => x.JobId).HasDatabaseName("fk_search_job_job");
            e.HasOne<JobEntity>().WithMany().HasForeignKey(x => x.JobId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_search_job_job");
            e.HasOne<SavedSearchEntity>().WithMany().HasForeignKey(x => x.SearchId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_search_job_search");
        });

        modelBuilder.Entity<SeekerContactEntity>(e =>
        {
            e.HasIndex(x => x.SeekerId).HasDatabaseName("fk_seeker_contacts_seeker");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.EmployerId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_seeker_contacts_employer");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.SeekerId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_seeker_contacts_seeker");
        });

        modelBuilder.Entity<SeekerOpenEntity>(e =>
        {
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_seeker_open_user");
        });

        modelBuilder.Entity<SessionEntity>(e =>
        {
            e.HasIndex(x => x.ExpiresAt).HasDatabaseName("idx_refresh_tokens_expiry");
            e.HasIndex(x => x.FamilyId).HasDatabaseName("idx_refresh_tokens_family");
            e.HasIndex(x => new { x.UserId, x.RevokedAt }).HasDatabaseName("idx_refresh_tokens_user");
            e.HasIndex(x => x.TokenHash).IsUnique().HasDatabaseName("uq_refresh_tokens_hash");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_refresh_tokens_user");
        });

        modelBuilder.Entity<SiteRatingEntity>(e =>
        {
            // BUG-36: one row per submission id.
            e.HasIndex(x => x.SubmissionId).IsUnique().HasDatabaseName("uq_site_ratings_submission");
        });

        modelBuilder.Entity<StoredFileEntity>(e =>
        {
            e.HasIndex(x => new { x.OwnerUserId, x.Kind, x.Id }).HasDatabaseName("idx_stored_files_owner");
            e.HasIndex(x => x.StorageKey).IsUnique().HasDatabaseName("uq_stored_files_key");
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.OwnerUserId).OnDelete(DeleteBehavior.SetNull).HasConstraintName("fk_stored_files_owner");
            e.ToTable(t => t.HasCheckConstraint("chk_stored_files_kind", "`kind` in ('cv','avatar','company_logo')"));
        });

        modelBuilder.Entity<UserEntity>(e =>
        {
            e.HasIndex(x => new { x.Role, x.DeletedAt, x.CreatedAt }).HasDatabaseName("idx_users_role_created");
            e.HasIndex(x => x.Email).IsUnique().HasDatabaseName("email");
            e.HasIndex(x => x.AvatarFileId).HasDatabaseName("fk_users_avatar_file");
            e.HasIndex(x => x.CvFileId).HasDatabaseName("fk_users_cv_file");
            e.HasIndex(x => new { x.Role, x.Status, x.DeletedAt }).HasDatabaseName("idx_users_role");
            e.HasOne(x => x.AvatarFile).WithMany().HasForeignKey(x => x.AvatarFileId).OnDelete(DeleteBehavior.SetNull).HasConstraintName("fk_users_avatar_file");
            e.HasOne(x => x.CvFile).WithMany().HasForeignKey(x => x.CvFileId).OnDelete(DeleteBehavior.SetNull).HasConstraintName("fk_users_cv_file");
        });

        modelBuilder.Entity<UserTotpEntity>(e =>
        {
            e.HasOne<UserEntity>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade).HasConstraintName("fk_totp_user");
        });
    }
}
