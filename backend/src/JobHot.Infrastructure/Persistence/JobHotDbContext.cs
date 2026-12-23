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
    public DbSet<UserEntity> Users => Set<UserEntity>();
    public DbSet<EmployerEntity> Employers => Set<EmployerEntity>();
    public DbSet<StoredFileEntity> StoredFiles => Set<StoredFileEntity>();
    public DbSet<CategoryEntity> Categories => Set<CategoryEntity>();
    public DbSet<JobEntity> Jobs => Set<JobEntity>();
    public DbSet<ApplicationEntity> Applications => Set<ApplicationEntity>();
    public DbSet<MessageEntity> Messages => Set<MessageEntity>();
    public DbSet<BillingOrderEntity> BillingOrders => Set<BillingOrderEntity>();
    public DbSet<BillingFeatureEntity> BillingFeatures => Set<BillingFeatureEntity>();
    public DbSet<SavedJobEntity> SavedJobs => Set<SavedJobEntity>();
    public DbSet<ContactMessageEntity> ContactMessages => Set<ContactMessageEntity>();
    public DbSet<SiteRatingEntity> SiteRatings => Set<SiteRatingEntity>();
    public DbSet<PasswordResetEntity> PasswordResets => Set<PasswordResetEntity>();
    public DbSet<AdminAuditEntity> AdminAudit => Set<AdminAuditEntity>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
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

        // Legacy columns are snake_case. Applied last so an explicit HasColumnName above (e.g. "password") wins.
        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            foreach (var property in entityType.GetProperties())
            {
                if (property.GetColumnName() == property.Name) property.SetColumnName(ToSnakeCase(property.Name));
            }
        }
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
