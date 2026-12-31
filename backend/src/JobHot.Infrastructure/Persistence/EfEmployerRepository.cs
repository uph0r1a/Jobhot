using JobHot.Application.Abstractions;
using JobHot.Application.Files;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfEmployerRepository(JobHotDbContext db, TimeProvider? clock = null) : IEmployerRepository
{
    // ---- company (its own row since patch 004; the employer is addressed by the id of their USER account) ------------
    public async Task<bool> SetLogoAsync(int employerId, NewStoredFile? file, CancellationToken ct) =>
        await db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            db.ChangeTracker.Clear();
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var companyId = await db.Employers.Where(e => e.UserId == employerId).Select(e => (int?)e.Id).FirstOrDefaultAsync(ct);
            if (companyId is null) return false;

            int? fileId = null;
            string? url = null;
            if (file is not null)
            {
                var stored = new StoredFileEntity
                {
                    OwnerUserId = employerId, Kind = file.Kind, StorageKey = file.StorageKey, OriginalName = file.OriginalName,
                    ContentType = file.ContentType, SizeBytes = file.SizeBytes, Sha256 = file.Sha256, CreatedAt = DateTime.UtcNow,
                };
                db.StoredFiles.Add(stored);
                await db.SaveChangesAsync(ct);
                fileId = stored.Id;
                url = LogoUrl.For(file.StorageKey);
            }

            await db.Employers.Where(e => e.Id == companyId)
                .ExecuteUpdateAsync(set => set.SetProperty(e => e.LogoFileId, fileId).SetProperty(e => e.UpdatedAt, DateTime.UtcNow), ct);
            // Postings carry the logo so that every list shows it; removing it only clears logos that were uploaded here.
            await db.Jobs.Where(j => j.CompanyId == companyId && (url != null || j.Logo!.StartsWith(LogoUrl.Prefix)))
                .ExecuteUpdateAsync(set => set.SetProperty(j => j.Logo, url), ct);
            await transaction.CommitAsync(ct);
            return true;
        });

    public Task<EmployerCompany?> GetCompanyAsync(int employerId, CancellationToken ct) =>
        db.Users.AsNoTracking().Where(u => u.Id == employerId && u.DeletedAt == null)
            .Select(u => new EmployerCompany(
                u.FullName, u.Email,
                u.Employer == null ? null : u.Employer.Name,
                u.Employer == null ? null : u.Employer.Industry,
                u.Employer == null ? null : u.Employer.Phone,
                u.Employer == null ? null : u.Employer.Address,
                u.Employer == null ? null : u.Employer.Description,
                u.Employer == null ? null : u.Employer.Website,
                u.Employer == null ? null : u.Employer.CompanySize,
                u.Employer == null ? null : u.Employer.TaxCode,
                u.Employer != null && u.Employer.VerifiedAt != null,
                u.Employer == null ? null : db.StoredFiles.Where(f => f.Id == u.Employer.LogoFileId).Select(f => LogoUrl.Prefix + f.StorageKey).FirstOrDefault()))
            .FirstOrDefaultAsync(ct);

    public async Task<bool> UpdateCompanyAsync(int employerId, CompanyUpdate update, CancellationToken ct)
    {
        if (!await db.Users.AnyAsync(u => u.Id == employerId && u.DeletedAt == null, ct)) return false;

        // Upsert: an account promoted to employer by an administrator (or created before patch 004) has no company row yet.
        var company = await db.Employers.FirstOrDefaultAsync(e => e.UserId == employerId, ct);
        var now = DateTime.UtcNow;
        if (company is null)
        {
            company = new EmployerEntity { UserId = employerId, CreatedAt = now };
            db.Employers.Add(company);
        }

        // NEW-13: a field that was not sent (null) keeps its value; an empty one clears it.
        static string? Merge(string? sent, string? stored) => sent is null ? stored : sent.Length == 0 ? null : sent;
        var taxCode = Merge(update.TaxCode, company.TaxCode);
        var website = Merge(update.Website, company.Website);

        // The badge was granted to a particular name, tax code, website and contact address: changing one withdraws it.
        var emailChanged = update.Email is not null && !await db.Users.AnyAsync(u => u.Id == employerId && u.Email == update.Email, ct);
        if (emailChanged || company.Name != update.Company || company.TaxCode != taxCode || company.Website != website)
            company.VerifiedAt = null;

        company.TaxCode = taxCode;
        company.Name = update.Company;
        company.Phone = Merge(update.Phone, company.Phone);
        company.Address = Merge(update.Address, company.Address);
        company.Website = website;
        company.CompanySize = Merge(update.CompanySize, company.CompanySize);
        company.Industry = Merge(update.Industry, company.Industry);
        company.Description = Merge(update.Bio, company.Description);
        company.UpdatedAt = now;

        if (update.Email is not null)
        {
            // "Update without loading": only the e-mail column of the user row is written (the other columns are never read).
            var stub = new UserEntity { Id = employerId, Email = update.Email };
            db.Users.Attach(stub);
            db.Entry(stub).Property(nameof(UserEntity.Email)).IsModified = true;
        }

        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            return false;
        }
    }

    // ---- jobs -----------------------------------------------------------------------------------------------------
    /// <summary>The employer's own, not deleted postings. Ownership = the company row of this user account.</summary>
    private IQueryable<JobEntity> OwnJobs(int employerId) =>
        db.Jobs.Where(j => j.Employer != null && j.Employer.UserId == employerId && j.DeletedAt == null);

    /// <summary>
    /// Same set as <see cref="OwnJobs"/>, written with an EXISTS subquery instead of a navigation: <c>ExecuteUpdate</c> then becomes a plain
    /// <c>UPDATE … WHERE EXISTS (…)</c> that MariaDB runs without a join in the UPDATE.
    /// </summary>
    private IQueryable<JobEntity> OwnJobsForWrite(int employerId) =>
        db.Jobs.Where(j => j.DeletedAt == null && db.Employers.Any(e => e.Id == j.CompanyId && e.UserId == employerId));

    private IQueryable<ApplicationEntity> OwnApplications(int employerId) =>
        db.Applications.Where(a => a.Job.Employer != null && a.Job.Employer.UserId == employerId && a.Job.DeletedAt == null);

    public async Task<PagedResult<EmployerJobSummary>> ListJobsAsync(int employerId, JobStatus? status, int page, int pageSize, CancellationToken ct)
    {
        var query = OwnJobs(employerId).AsNoTracking();
        if (status is { } wanted) query = query.Where(j => j.Status == wanted);

        var total = await query.CountAsync(ct);
        var items = await query
            .OrderByDescending(j => j.CreatedAt).ThenBy(j => j.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(j => new EmployerJobSummary(
                j.Id, j.Title, j.Location, j.WorkType, j.Level, j.Salary, j.Status, j.Deadline, j.CreatedAt,
                j.Category == null ? null : j.Category.Name,
                db.Applications.Count(a => a.JobId == j.Id),
                j.RejectReason))
            .ToListAsync(ct);

        return new PagedResult<EmployerJobSummary>(items, total);
    }

    public Task<Job?> FindOwnedJobAsync(int employerId, int jobId, CancellationToken ct) =>
        OwnJobs(employerId).AsNoTracking().Where(j => j.Id == jobId).Select(EfJobRepository.ToDomain).FirstOrDefaultAsync(ct);

    public Task<bool> CategoryExistsAsync(int categoryId, CancellationToken ct) => db.Categories.AnyAsync(c => c.Id == categoryId, ct);

    public async Task<int> CreateJobAsync(int employerId, NewJob job, CancellationToken ct)
    {
        // The service has already checked that the company has a name, which only exists on a company row.
        var companyId = await db.Employers.Where(e => e.UserId == employerId).Select(e => (int?)e.Id).FirstOrDefaultAsync(ct)
            ?? throw new InvalidOperationException("The employer has no company row.");

        var logoKey = await db.Employers.Where(e => e.Id == companyId && e.LogoFileId != null)
            .SelectMany(e => db.StoredFiles.Where(f => f.Id == e.LogoFileId), (_, f) => f.StorageKey).FirstOrDefaultAsync(ct);

        var entity = new JobEntity
        {
            Logo = logoKey is null ? null : LogoUrl.For(logoKey),
            CompanyId = companyId,
            Status = job.Status,
            Applicants = 0,
            Company = job.Company,
            CompanyWebsite = job.Website,
            CompanySize = job.CompanySize,
            CompanyField = job.Field,
            CompanyAddress = job.Address,
            CompanyDescription = job.CompanyDescription,
        };
        Apply(entity, job.Fields);
        db.Jobs.Add(entity);
        await db.SaveChangesAsync(ct);
        return entity.Id;
    }

    public async Task<bool> UpdateJobAsync(int employerId, int jobId, JobFields fields, CancellationToken ct)
    {
        var entity = await OwnJobs(employerId).FirstOrDefaultAsync(j => j.Id == jobId, ct);
        if (entity is null) return false;

        Apply(entity, fields);
        if (fields.NeedsReview && entity.Status == JobStatus.Active) entity.Status = JobStatus.Pending;
        await db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> SetJobStatusAsync(int employerId, int jobId, JobStatus status, CancellationToken ct, string? screeningFlags = null) =>
        await OwnJobsForWrite(employerId).Where(j => j.Id == jobId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.Status, status).SetProperty(j => j.RejectReason, (string?)null).SetProperty(j => j.ScreeningFlags, screeningFlags), ct) > 0;

    public async Task<DeleteJobOutcome> DeleteJobWithoutApplicationsAsync(int employerId, int jobId, CancellationToken ct)
    {
        // Soft delete (patch 004), still in ONE statement: the NOT EXISTS guard and the write cannot be separated by a concurrent application.
        // The posting is closed as well, so nothing that still points at it can show it as open.
        var now = DateTime.UtcNow;
        var deleted = await OwnJobsForWrite(employerId)
            .Where(j => j.Id == jobId && !db.Applications.Any(a => a.JobId == j.Id))
            .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.DeletedAt, (DateTime?)now).SetProperty(j => j.Status, JobStatus.Closed), ct);
        if (deleted > 0) return DeleteJobOutcome.Deleted;

        var stillThere = await OwnJobs(employerId).AnyAsync(j => j.Id == jobId, ct);
        return stillThere ? DeleteJobOutcome.HasApplications : DeleteJobOutcome.NotFound;
    }

    private static void Apply(JobEntity entity, JobFields f)
    {
        entity.Title = f.Title;
        entity.ScreeningFlags = f.ScreeningFlags;
        entity.Description = f.Description;
        entity.Requirements = f.Requirements;
        entity.Benefits = f.Benefits;
        entity.Responsibilities = f.Responsibilities;
        entity.Salary = f.Salary;
        entity.SalaryMin = f.SalaryMin;
        entity.SalaryMax = f.SalaryMax;
        entity.SalaryCurrency = f.SalaryCurrency;
        entity.SalaryNegotiable = f.SalaryNegotiable;
        entity.Location = f.Location;
        entity.WorkType = f.WorkType;
        entity.WorkMode = f.WorkMode;
        entity.Level = f.Level;
        entity.CategoryId = f.CategoryId;
        entity.Quantity = f.Quantity;
        entity.RequiresCv = f.RequiresCv;
        entity.Gender = f.Gender;
        entity.Experience = f.Experience;
        entity.Deadline = f.Deadline;
    }

    // ---- applicants -----------------------------------------------------------------------------------------------
    public async Task<PagedResult<Applicant>> ListApplicantsAsync(int employerId, int? jobId, ApplicationStatus? status, int page, int pageSize, CancellationToken ct, string? search = null, ApplicantSort sort = ApplicantSort.Newest)
    {
        var query = OwnApplications(employerId).AsNoTracking();
        if (jobId is { } id) query = query.Where(a => a.JobId == id);
        if (status is { } wanted) query = query.Where(a => a.Status == wanted);

        if (search is not null)
        {
            var words = EfHelpers.ContainsPattern(search);
            query = query.Where(a => EF.Functions.Like(EF.Functions.Collate(a.User.FullName, EfHelpers.SearchCollation), words, EfHelpers.LikeEscapeCharacter)
                || EF.Functions.Like(EF.Functions.Collate(a.User.Email, EfHelpers.SearchCollation), words, EfHelpers.LikeEscapeCharacter)
                || (a.User.Skills != null && EF.Functions.Like(EF.Functions.Collate(a.User.Skills!, EfHelpers.SearchCollation), words, EfHelpers.LikeEscapeCharacter)));
        }

        var total = await query.CountAsync(ct);
        var ordered = sort switch
        {
            ApplicantSort.Oldest => query.OrderBy(a => a.AppliedAt),
            ApplicantSort.Name => query.OrderBy(a => a.User.FullName),
            _ => query.OrderByDescending(a => a.AppliedAt),
        };
        var items = await ordered.ThenBy(a => a.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(a => new Applicant(
                a.Id, a.JobId, a.Job.Title, a.Status, a.AppliedAt, a.UserId,
                a.User.FullName, a.User.Email, a.User.Phone, a.User.Address, a.User.Position, a.User.Experience, a.User.Skills,
                // The application's own CV, else the candidate's current one.
                // Withdrawing hides the CV from the employer.
                a.Status != ApplicationStatus.Withdrawn && (a.CvFileId != null || a.User.CvFileId != null),
                a.Status == ApplicationStatus.Withdrawn ? null : a.CvFile != null ? a.CvFile.OriginalName : a.User.CvFile != null ? a.User.CvFile.OriginalName : null)
            {
                CoverLetter = a.CoverLetter,
                Note = db.ApplicationNotes.Where(n => n.ApplicationId == a.Id && n.EmployerId == employerId).Select(n => n.Note).FirstOrDefault(),
            })
            .ToListAsync(ct);

        return new PagedResult<Applicant>(items, total);
    }

    public async Task<StatusUpdate> UpdateApplicationStatusAsync(int employerId, int applicationId, ApplicationStatus status, CancellationToken ct)
    {
        var owned = await OwnApplications(employerId).AnyAsync(a => a.Id == applicationId, ct);
        if (!owned) return new StatusUpdate(StatusChange.NotFound);

        // The status and its history entry are written together. EnableRetryOnFailure needs the execution strategy.
        var changed = await db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            db.ChangeTracker.Clear();
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var rows = await db.Applications.Where(a => a.Id == applicationId && a.Status != status && a.Status != ApplicationStatus.Withdrawn)
                .ExecuteUpdateAsync(setters => setters.SetProperty(a => a.Status, status), ct);
            if (rows == 0) return false;
            db.ApplicationEvents.Add(new ApplicationEventEntity { ApplicationId = applicationId, Status = status.ToDb(), CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            return true;
        });

        var row = await db.Applications.AsNoTracking().Where(a => a.Id == applicationId)
            .Select(a => new { a.Status, a.Job.Title, a.User.Email, Live = a.User.DeletedAt == null && a.User.Status == UserStatus.Active })
            .FirstAsync(ct);
        if (!changed) return new StatusUpdate(row.Status == ApplicationStatus.Withdrawn ? StatusChange.Withdrawn : StatusChange.Unchanged);
        return new StatusUpdate(StatusChange.Changed, row.Live ? row.Email : null, row.Title);
    }

    public async Task<bool> SetApplicationNoteAsync(int employerId, int applicationId, string? note, DateTime now, CancellationToken ct)
    {
        if (!await OwnApplications(employerId).AnyAsync(a => a.Id == applicationId, ct)) return false;

        if (note is null)
        {
            await db.ApplicationNotes.Where(n => n.ApplicationId == applicationId).ExecuteDeleteAsync(ct);
            return true;
        }

        Task<int> Overwrite() => db.ApplicationNotes.Where(n => n.ApplicationId == applicationId).ExecuteUpdateAsync(set => set
            .SetProperty(n => n.EmployerId, employerId).SetProperty(n => n.Note, note).SetProperty(n => n.UpdatedAt, now), ct);

        if (await Overwrite() > 0) return true;

        var added = db.ApplicationNotes.Add(new ApplicationNoteEntity { ApplicationId = applicationId, EmployerId = employerId, Note = note, UpdatedAt = now });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Another save created the row in between: write over it.
            added.State = EntityState.Detached;
            if (await Overwrite() == 0) throw;
        }

        return true;
    }

    public Task<ApplicantContact?> FindApplicantContactAsync(int employerId, int applicationId, CancellationToken ct) =>
        OwnApplications(employerId).AsNoTracking().Where(a => a.Id == applicationId)
            .Select(a => new ApplicantContact(
                a.User.DeletedAt == null && a.User.Status == UserStatus.Active ? a.User.Email : null,
                a.Job.Title, a.Job.Employer!.Name, db.Users.Where(u => u.Id == employerId).Select(u => u.Email).First(),
                a.Status == ApplicationStatus.Withdrawn))
            .FirstOrDefaultAsync(ct);

    public Task<ApplicationCv?> FindApplicantCvAsync(int employerId, int applicationId, CancellationToken ct) =>
        OwnApplications(employerId).AsNoTracking().Where(a => a.Id == applicationId)
            .Select(a => a.Status == ApplicationStatus.Withdrawn ? new ApplicationCv(null, null, null, true) : new ApplicationCv(
                a.CvFile != null ? a.CvFile.StorageKey : a.User.CvFile != null ? a.User.CvFile.StorageKey : null,
                a.CvFile != null ? a.CvFile.ContentType : a.User.CvFile != null ? a.User.CvFile.ContentType : null,
                a.CvFile != null ? a.CvFile.OriginalName : a.User.CvFile != null ? a.User.CvFile.OriginalName : null, false))
            .FirstOrDefaultAsync(ct);

    public async Task<EmployerSummary> GetSummaryAsync(int employerId, CancellationToken ct)
    {
        // Six small indexed counts: simple enough that every one is a single COUNT(*) with no grouping.
        // NEW-107: "hiring" means applications are still taken, not only that the posting is published.
        var today = JobCalendar.Today(clock ?? TimeProvider.System);
        var active = await OwnJobs(employerId).CountAsync(j => j.Status == JobStatus.Active && (j.Deadline == null || j.Deadline >= today), ct);
        var pending = await OwnJobs(employerId).CountAsync(j => j.Status == JobStatus.Pending, ct);
        var closed = await OwnJobs(employerId).CountAsync(j => j.Status == JobStatus.Closed, ct);
        var applicants = await OwnApplications(employerId).CountAsync(ct);
        var fresh = await OwnApplications(employerId).CountAsync(a => a.Status == ApplicationStatus.New, ct);
        var shortlisted = await OwnApplications(employerId).CountAsync(a => a.Status == ApplicationStatus.Shortlisted, ct);

        return new EmployerSummary(active, pending, closed, applicants, fresh, shortlisted);
    }
}
