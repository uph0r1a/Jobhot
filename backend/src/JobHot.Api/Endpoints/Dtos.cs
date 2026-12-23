using System.Globalization;
using JobHot.Application.Auth;
using JobHot.Domain;

namespace JobHot.Api.Endpoints;

public sealed record CompanyDto(string? Website, string? Size, string? Field, string? Address, string? Description);

public sealed record JobDto(
    int Id,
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
    CompanyDto CompanyInfo,
    int? CategoryId,
    string? CategoryName,
    string? CategoryIcon,
    int? Applicants,
    string? Deadline,
    string Status,
    string? CreatedAt,
    long? SalaryMin = null,
    long? SalaryMax = null,
    string SalaryCurrency = "VND",
    bool SalaryNegotiable = false)
{
    public static JobDto From(Job job) => new(
        job.Id, job.Title, job.Company, job.Logo, job.Location, job.WorkType, job.Level, job.Salary,
        job.Description, job.Requirements, job.Benefits, job.Responsibilities, job.Quantity, job.Gender, job.Experience,
        new CompanyDto(job.CompanyWebsite, job.CompanySize, job.CompanyField, job.CompanyAddress, job.CompanyDescription),
        job.CategoryId, job.CategoryName, job.CategoryIcon, job.Applicants,
        job.Deadline?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        job.Status.ToDb(),
        job.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture),
        job.SalaryMin, job.SalaryMax, job.SalaryCurrency, job.SalaryNegotiable);
}

public sealed record RelatedJobDto(int Id, string Title, string Company, string? Salary, string Location)
{
    public static RelatedJobDto From(RelatedJob job) => new(job.Id, job.Title, job.Company, job.Salary, job.Location);
}

public sealed record JobDetailDto(JobDto Job, IReadOnlyList<RelatedJobDto> RelatedJobs);

public sealed record PagedDto<T>(IReadOnlyList<T> Items, int Page, int PageSize, int Total);

public sealed record CategoryDto(int Id, string Name, string? Icon, int JobCount)
{
    public static CategoryDto From(CategoryWithCount category) => new(category.Id, category.Name, category.Icon, category.Count);
}

public sealed record StatsDto(int Jobs, int Companies, int Candidates);

public sealed record UserDto(int Id, string Name, string Email, string Role, string? Industry, string? Company, string? Avatar)
{
    public static UserDto From(AuthenticatedUser user) =>
        new(user.Id, user.Name, user.Email, user.Role.ToDb(), user.Industry, user.Company, user.Avatar);
}

public sealed record LoginRequest(string? Email, string? Password, bool? RememberMe = null);

/// <summary>For a browser client (<c>X-JobHot-Client: web</c>) <c>AccessToken</c> is null and <c>TokenType</c> is "Cookie": the ticket went into the HttpOnly session cookie (SEC-10).</summary>
public sealed record LoginResponse(string? AccessToken, string TokenType, int ExpiresIn, UserDto User);

public sealed record RegisterResponse(string Role);

public sealed record JobsQuery(string? Keyword, string? WorkType, string? Level, string? Location, string? Category, int? Page, int? PageSize);

public sealed record SavedJobDto(int JobId, string? SavedAt, string Title, string Company, string Location, string? Salary, string WorkType, string Level, string? Logo, string? Deadline)
{
    public static SavedJobDto From(SavedJob job) => new(
        job.JobId, job.SavedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture), job.Title, job.Company, job.Location,
        job.Salary, job.WorkType, job.Level, job.Logo, job.Deadline?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
}

public sealed record ApplicationDto(int Id, int JobId, string Status, string? AppliedAt, string Title, string Company, string Location, string? Salary, string? Logo)
{
    public static ApplicationDto From(AppliedJob job) => new(
        job.Id, job.JobId, job.Status.ToDb(), job.AppliedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture),
        job.Title, job.Company, job.Location, job.Salary, job.Logo);
}

public sealed record JobStateDto(bool Applied, bool Saved);

public sealed record ProfileDto(
    int Id, string FullName, string Email, string? Phone, string? Dob, string? Gender, string? Address, string? Position,
    string? Experience, string? Skills, string? Industry, string? Bio, string? Education, string? Avatar, string? CvName)
{
    public static ProfileDto From(SeekerProfile p) => new(
        p.Id, p.FullName, p.Email, p.Phone, p.Dob?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), p.Gender, p.Address, p.Position,
        p.Experience, p.Skills, p.Industry, p.Bio, p.Education, p.Avatar, p.CvName);
}

public sealed record UpdateProfileBody(
    string? FullName, string? Email, string? Phone, string? Dob, string? Gender, string? Address, string? Position,
    string? Experience, string? Skills, string? Industry, string? Bio, string? Avatar, string? Cv, string? CvName);

public sealed record EmployerCompanyDto(string FullName, string Email, string? Company, string? Industry, string? Phone, string? Address, string? Bio, string? Website, string? CompanySize)
{
    public static EmployerCompanyDto From(EmployerCompany c) => new(c.FullName, c.Email, c.Company, c.Industry, c.Phone, c.Address, c.Bio, c.Website, c.CompanySize);
}

public sealed record CompanyBody(string? Company, string? Email, string? Phone, string? Address, string? Website, string? CompanySize, string? Industry, string? Bio);

public sealed record EmployerJobSummaryDto(int Id, string Title, string Location, string WorkType, string Level, string? Salary, string Status, string? Deadline, string? CreatedAt, string? CategoryName, int ApplicationCount)
{
    public static EmployerJobSummaryDto From(EmployerJobSummary j) => new(
        j.Id, j.Title, j.Location, j.WorkType, j.Level, j.Salary, j.Status.ToDb(),
        j.Deadline?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        j.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture),
        j.CategoryName, j.ApplicationCount);
}

public sealed record EmployerJobBody(
    string? Title, string? Description, string? Requirements, string? Benefits, string? Responsibilities, string? Salary,
    string? Location, string? WorkType, string? Level, int? CategoryId, int? Quantity, string? Gender, string? Experience, string? Deadline,
    long? SalaryMin = null, long? SalaryMax = null, string? SalaryCurrency = null, bool SalaryNegotiable = false);

public sealed record ApplicantDto(
    int ApplicationId, int JobId, string JobTitle, string Status, string? AppliedAt, int UserId, string FullName, string Email,
    string? Phone, string? Address, string? Position, string? Experience, string? Skills, bool HasCv, string? CvName)
{
    public static ApplicantDto From(Applicant a) => new(
        a.ApplicationId, a.JobId, a.JobTitle, a.Status.ToDb(), a.AppliedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture),
        a.UserId, a.FullName, a.Email, a.Phone, a.Address, a.Position, a.Experience, a.Skills, a.HasCv, a.CvName);
}

public sealed record StatusBody(string? Status);

public sealed record ContactBody(string? Name, string? Email, string? Message);

public sealed record RatingBody(int Rating, string? Comment);

public sealed record EmployerSummaryDto(int ActiveJobs, int PendingJobs, int ClosedJobs, int TotalApplicants, int NewApplicants, int ShortlistedApplicants)
{
    public static EmployerSummaryDto From(EmployerSummary s) => new(s.ActiveJobs, s.PendingJobs, s.ClosedJobs, s.TotalApplicants, s.NewApplicants, s.ShortlistedApplicants);
}

// ---- password reset ---------------------------------------------------------------------------------------------

public sealed record ForgotPasswordBody(string? Email);

public sealed record VerifyOtpBody(string? Email, string? Otp);

public sealed record VerifyOtpResponse(string VerificationToken);

public sealed record ResetPasswordBody(string? Email, string? Password, string? VerificationToken);

// ---- administration ---------------------------------------------------------------------------------------------

public sealed record AdminCategoryStatDto(string Name, string? Icon, int JobCount);

public sealed record AdminStatsDto(
    int TotalJobs, int ActiveJobs, int PendingJobs, int TotalUsers, int TotalEmployers, int TotalSeekers, int TotalCategories, int TotalApplications,
    IReadOnlyList<AdminCategoryStatDto> CategoryStats)
{
    public static AdminStatsDto From(AdminStats s) => new(
        s.TotalJobs, s.ActiveJobs, s.PendingJobs, s.TotalUsers, s.TotalEmployers, s.TotalSeekers, s.TotalCategories, s.TotalApplications,
        s.CategoryStats.Select(c => new AdminCategoryStatDto(c.Name, c.Icon, c.JobCount)).ToList());
}

public sealed record AdminUserDto(int Id, string FullName, string Email, string Role, string Status, string? Company, string? Position, string? CreatedAt)
{
    public static AdminUserDto From(AdminUserRow u) => new(
        u.Id, u.FullName, u.Email, u.Role.ToDb(), u.Status.ToDb(), u.Company, u.Position,
        u.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture));
}

public sealed record AdminUserBody(string? FullName, string? Email, string? Role, string? Status);

public sealed record AdminJobDto(
    int Id, string Title, string Company, string Location, string WorkType, string Level, string? Salary, string Status,
    string? CreatedAt, string? Deadline, int ApplicationCount, int? CategoryId, string? CategoryName, string? CategoryIcon)
{
    public static AdminJobDto From(AdminJobRow j) => new(
        j.Id, j.Title, j.Company, j.Location, j.WorkType, j.Level, j.Salary, j.Status.ToDb(),
        j.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture),
        j.Deadline?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        j.ApplicationCount, j.CategoryId, j.CategoryName, j.CategoryIcon);
}

public sealed record AdminJobBody(string? Status, string? Title, string? Company, string? Location, string? Salary);

public sealed record AdminCategoryDto(int Id, string Name, string? Icon, string? CreatedAt, int JobCount)
{
    public static AdminCategoryDto From(AdminCategory c) => new(c.Id, c.Name, c.Icon, c.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture), c.JobCount);
}

public sealed record CategoryBody(string? Name, string? Icon);

public sealed record CategoryCreatedDto(int Id);

// ---- inbox + audit ----------------------------------------------------------------------------------------------

/// <summary>The sender's IP address is stored but deliberately not exposed.</summary>
public sealed record ContactMessageDto(int Id, string Name, string Email, string Message, string? CreatedAt)
{
    public static ContactMessageDto From(ContactMessageRow m) => new(m.Id, m.Name, m.Email, m.Message, m.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture));
}

public sealed record RatingDto(int Id, int Rating, string? Comment, string? CreatedAt)
{
    public static RatingDto From(RatingRow r) => new(r.Id, r.Rating, r.Comment, r.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture));
}

public sealed record RatingSummaryDto(int Count, double Average, IReadOnlyList<int> Distribution)
{
    public static RatingSummaryDto From(RatingSummary s) => new(s.Count, s.Average, s.Distribution);
}

public sealed record AuditEntryDto(int Id, int AdminId, string? AdminName, string? AdminEmail, string Action, string TargetType, int? TargetId, string? TargetLabel, string? Details, string CreatedAt)
{
    public static AuditEntryDto From(AuditRow a) => new(
        a.Id, a.AdminId, a.AdminName, a.AdminEmail, a.Action, a.TargetType, a.TargetId, a.TargetLabel, a.Details,
        a.CreatedAt.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture)); // UTC, unlike the legacy database-local timestamps
}
