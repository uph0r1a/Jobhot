using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfEmployerRepository(JobHotDbContext db) : IEmployerRepository
{
    // ---- company (its own row since patch 004; the employer is addressed by the id of their USER account) ------------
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
                u.Employer == null ? null : u.Employer.CompanySize))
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

        company.Name = update.Company;
        company.Phone = update.Phone;
        company.Address = update.Address;
        company.Website = update.Website;
        company.CompanySize = update.CompanySize;
        company.Industry = update.Industry;
        company.Description = update.Bio;
        company.UpdatedAt = now;

        if (update.Email is not null)
        {
            // "Update without loading": only the e-mail column of the user row is written (the CV / avatar columns are never read).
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
                db.Applications.Count(a => a.JobId == j.Id)))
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

        var entity = new JobEntity
        {
            CompanyId = companyId,
            Status = JobStatus.Pending,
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
        await db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> SetJobStatusAsync(int employerId, int jobId, JobStatus status, CancellationToken ct) =>
        await OwnJobsForWrite(employerId).Where(j => j.Id == jobId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.Status, status), ct) > 0;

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
        entity.Level = f.Level;
        entity.CategoryId = f.CategoryId;
        entity.Quantity = f.Quantity;
        entity.Gender = f.Gender;
        entity.Experience = f.Experience;
        entity.Deadline = f.Deadline;
    }

    // ---- applicants -----------------------------------------------------------------------------------------------
    public async Task<PagedResult<Applicant>> ListApplicantsAsync(int employerId, int? jobId, ApplicationStatus? status, int page, int pageSize, CancellationToken ct)
    {
        var query = OwnApplications(employerId).AsNoTracking();
        if (jobId is { } id) query = query.Where(a => a.JobId == id);
        if (status is { } wanted) query = query.Where(a => a.Status == wanted);

        var total = await query.CountAsync(ct);
        var items = await query
            .OrderByDescending(a => a.AppliedAt).ThenBy(a => a.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(a => new Applicant(
                a.Id, a.JobId, a.Job.Title, a.Status, a.AppliedAt, a.UserId,
                a.User.FullName, a.User.Email, a.User.Phone, a.User.Address, a.User.Position, a.User.Experience, a.User.Skills,
                // The application's own CV, else the candidate's current one, else a legacy base64 CV (IS NOT NULL: the bytes are never loaded for the list).
                a.CvFileId != null || a.User.CvFileId != null || a.User.CvData != null,
                a.CvFile != null ? a.CvFile.OriginalName : a.User.CvFile != null ? a.User.CvFile.OriginalName : a.User.CvName))
            .ToListAsync(ct);

        return new PagedResult<Applicant>(items, total);
    }

    public async Task<bool> UpdateApplicationStatusAsync(int employerId, int applicationId, ApplicationStatus status, CancellationToken ct)
    {
        var owned = await OwnApplications(employerId).AnyAsync(a => a.Id == applicationId, ct);
        if (!owned) return false;

        await db.Applications.Where(a => a.Id == applicationId).ExecuteUpdateAsync(setters => setters.SetProperty(a => a.Status, status), ct);
        return true;
    }

    public Task<ApplicationCv?> FindApplicantCvAsync(int employerId, int applicationId, CancellationToken ct) =>
        OwnApplications(employerId).AsNoTracking().Where(a => a.Id == applicationId)
            .Select(a => new ApplicationCv(
                a.CvFile != null ? a.CvFile.StorageKey : a.User.CvFile != null ? a.User.CvFile.StorageKey : null,
                a.CvFile != null ? a.CvFile.ContentType : a.User.CvFile != null ? a.User.CvFile.ContentType : null,
                a.CvFile != null ? a.CvFile.OriginalName : a.User.CvFile != null ? a.User.CvFile.OriginalName : a.User.CvName,
                a.CvFile == null && a.User.CvFile == null ? a.User.CvData : null))
            .FirstOrDefaultAsync(ct);

    public async Task<EmployerSummary> GetSummaryAsync(int employerId, CancellationToken ct)
    {
        // Six small indexed counts: simple enough that every one is a single COUNT(*) with no grouping.
        var active = await OwnJobs(employerId).CountAsync(j => j.Status == JobStatus.Active, ct);
        var pending = await OwnJobs(employerId).CountAsync(j => j.Status == JobStatus.Pending, ct);
        var closed = await OwnJobs(employerId).CountAsync(j => j.Status == JobStatus.Closed, ct);
        var applicants = await OwnApplications(employerId).CountAsync(ct);
        var fresh = await OwnApplications(employerId).CountAsync(a => a.Status == ApplicationStatus.New, ct);
        var shortlisted = await OwnApplications(employerId).CountAsync(a => a.Status == ApplicationStatus.Shortlisted, ct);

        return new EmployerSummary(active, pending, closed, applicants, fresh, shortlisted);
    }
}
