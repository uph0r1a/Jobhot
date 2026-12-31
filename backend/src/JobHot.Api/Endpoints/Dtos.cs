using System.Globalization;
using JobHot.Api.Infrastructure;
using JobHot.Application.Auth;
using JobHot.Application.Employer;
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
    [property: WireValues(typeof(JobStatus))] string Status,
    string? CreatedAt,
    long? SalaryMin = null,
    long? SalaryMax = null,
    string SalaryCurrency = "VND",
    bool SalaryNegotiable = false, string? WorkMode = null, bool CompanyVerified = false)
{
    public bool RequiresCv { get; init; }

    /// <summary>NEW-107: whether applications are still taken, by the server's clock (<see cref="JobCalendar"/>).</summary>
    public bool IsOpen { get; init; }

    /// <summary>BUG-16: days left to apply by the server's clock (1 = closes tonight, 0 = passed), null without a deadline.</summary>
    public int? DaysLeft { get; init; }

    public static JobDto From(Job job, DateOnly today) => new(
        job.Id, job.Title, job.Company, job.Logo, job.Location, job.WorkType, job.Level, job.Salary,
        job.Description, job.Requirements, job.Benefits, job.Responsibilities, job.Quantity, job.Gender, job.Experience,
        new CompanyDto(job.CompanyWebsite, job.CompanySize, job.CompanyField, job.CompanyAddress, job.CompanyDescription),
        job.CategoryId, job.CategoryName, job.CategoryIcon, job.Applicants,
        job.Deadline?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        job.Status.ToDb(),
        job.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture),
        job.SalaryMin, job.SalaryMax, job.SalaryCurrency, job.SalaryNegotiable, job.WorkMode, job.CompanyVerified) { RequiresCv = job.RequiresCv, IsOpen = JobCalendar.IsOpen(job.Status, job.Deadline, today), DaysLeft = JobCalendar.DaysLeft(job.Deadline, today) };
}

/// <summary>NEW-108: one row of a public list. No description, requirements, benefits or company text: <c>GET /jobs/{id}</c> has them.</summary>
public sealed record JobSummaryDto(
    int Id, string Title, string Company, string? Logo, string Location, string WorkType, string Level, string? Salary, int? Quantity, string? Gender,
    string? Experience, int? CategoryId, string? CategoryName, string? CategoryIcon, int? Applicants, string? Deadline,
    [property: WireValues(typeof(JobStatus))] string Status, string? CreatedAt, long? SalaryMin, long? SalaryMax, string SalaryCurrency,
    bool SalaryNegotiable, string? WorkMode, bool CompanyVerified, bool RequiresCv, bool IsOpen, int? DaysLeft)
{
    public static JobSummaryDto From(Job job, DateOnly today)
    {
        var full = JobDto.From(job, today);
        return new(full.Id, full.Title, full.Company, full.Logo, full.Location, full.WorkType, full.Level, full.Salary, full.Quantity, full.Gender,
            full.Experience, full.CategoryId, full.CategoryName, full.CategoryIcon, full.Applicants, full.Deadline, full.Status, full.CreatedAt,
            full.SalaryMin, full.SalaryMax, full.SalaryCurrency, full.SalaryNegotiable, full.WorkMode, full.CompanyVerified, full.RequiresCv, full.IsOpen, full.DaysLeft);
    }
}

/// <summary>NEW-108: <c>nextCursor</c> is null on the last page; pass it back as <c>cursor</c> to continue.</summary>
public sealed record JobListPageDto(IReadOnlyList<JobSummaryDto> Items, int Page, int PageSize, int Total, string? NextCursor);

public sealed record RejectJobBody(string? Reason, string? Version = null);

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

public sealed record UserDto(int Id, string Name, string Email, [property: WireValues(typeof(UserRole))] string Role, string? Industry, string? Company, string? Avatar)
{
    public static UserDto From(AuthenticatedUser user) =>
        new(user.Id, user.Name, user.Email, user.Role.ToDb(), user.Industry, user.Company, user.Avatar);
}

public sealed record LoginRequest(string? Email, string? Password, bool? RememberMe = null, string? Code = null);

/// <summary>For a browser client (<c>X-JobHot-Client: web</c>) <c>AccessToken</c> is null and <c>TokenType</c> is "Cookie": the ticket went into the HttpOnly session cookie (SEC-10).</summary>
public sealed record LoginResponse(string? AccessToken, string TokenType, int ExpiresIn, UserDto User);

public sealed record RegisterResponse([property: WireValues(typeof(UserRole), UserRole.Admin)] string Role)
{
    /// <summary>NEW-115: "avatar_not_saved" when the account was created without the picture that was sent.</summary>
    public string? Warning { get; init; }
}

public sealed record JobsQuery(string? Keyword, string? WorkType, string? Level, string? Location, string? Category, int? Page, int? PageSize, string? Cursor = null);

public sealed record SavedJobDto(int JobId, string? SavedAt, string Title, string Company, string Location, string? Salary, string WorkType, string Level, string? Logo, string? Deadline, int? ListId, int? DaysLeft)
{
    public static SavedJobDto From(SavedJob job, DateOnly today) => new(
        job.JobId, job.SavedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture), job.Title, job.Company, job.Location,
        job.Salary, job.WorkType, job.Level, job.Logo, job.Deadline?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), job.ListId,
        JobCalendar.DaysLeft(job.Deadline, today));
}

public sealed record ApplicationDto(int Id, int JobId, [property: WireValues(typeof(ApplicationStatus))] string Status, string? AppliedAt, string Title, string Company, string Location, string? Salary, string? Logo, bool Closed, IReadOnlyList<ApplicationEventDto> History, bool Unread, bool CanMessage)
{
    public static ApplicationDto From(AppliedJob job) => new(
        job.Id, job.JobId, job.Status.ToDb(), job.AppliedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture),
        job.Title, job.Company, job.Location, job.Salary, job.Logo, job.Closed,
        (job.History ?? []).Select(e => new ApplicationEventDto(e.Status.ToDb(), e.At.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture))).ToList(), job.Unread, job.CanMessage);
}

public sealed record ApplicationEventDto([property: WireValues(typeof(ApplicationStatus))] string Status, string At);

public sealed record SeenBody(int[]? Ids);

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
    string? Experience, string? Skills, string? Industry, string? Bio, string? Education = null);

public sealed record EmployerCompanyDto(string FullName, string Email, string? Company, string? Industry, string? Phone, string? Address, string? Bio, string? Website, string? CompanySize, string? TaxCode = null, bool Verified = false, string? Logo = null)
{
    public static EmployerCompanyDto From(EmployerCompany c) => new(c.FullName, c.Email, c.Company, c.Industry, c.Phone, c.Address, c.Bio, c.Website, c.CompanySize, c.TaxCode, c.Verified, c.Logo);
}

public sealed record CompanyBody(string? Company, string? Email, string? Phone, string? Address, string? Website, string? CompanySize, string? Industry, string? Bio, string? TaxCode = null);

public sealed record EmployerVerificationBody(bool Verified, string? Company);

public sealed record JobOptionsDto(IReadOnlyList<string> WorkTypes, IReadOnlyList<string> Levels, IReadOnlyList<string> Locations, IReadOnlyList<string> Experiences);

public sealed record EmployerJobSummaryDto(int Id, string Title, string Location, string WorkType, string Level, string? Salary, [property: WireValues(typeof(JobStatus))] string Status, string? Deadline, string? CreatedAt, string? CategoryName, int ApplicationCount, string? RejectReason = null)
{
    public static EmployerJobSummaryDto From(EmployerJobSummary j) => new(
        j.Id, j.Title, j.Location, j.WorkType, j.Level, j.Salary, j.Status.ToDb(),
        j.Deadline?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        j.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture),
        j.CategoryName, j.ApplicationCount, j.RejectReason);
}

public sealed record EmployerJobBody(
    string? Title, string? Description, string? Requirements, string? Benefits, string? Responsibilities, string? Salary,
    string? Location, string? WorkType, string? Level, int? CategoryId, int? Quantity, string? Gender, string? Experience, string? Deadline,
    long? SalaryMin = null, long? SalaryMax = null, string? SalaryCurrency = null, bool SalaryNegotiable = false, string? WorkMode = null, bool? RequiresCv = null);

public sealed record ApplicantDto(
    int ApplicationId, int JobId, string JobTitle, [property: WireValues(typeof(ApplicationStatus))] string Status, string? AppliedAt, int UserId, string FullName, string Email,
    string? Phone, string? Address, string? Position, string? Experience, string? Skills, bool HasCv, string? CvName)
{
    public string? CoverLetter { get; init; }
    public string? Note { get; init; }

    public static ApplicantDto From(Applicant a) => new(
        a.ApplicationId, a.JobId, a.JobTitle, a.Status.ToDb(), a.AppliedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture),
        a.UserId, a.FullName, a.Email, a.Phone, a.Address, a.Position, a.Experience, a.Skills, a.HasCv, a.CvName) { CoverLetter = a.CoverLetter, Note = a.Note };
}

public sealed record StatusBody(string? Status);

public sealed record ContactBody(string? Name, string? Email, string? Message);

public sealed record RatingBody(int Rating, string? Comment, string? SubmissionId = null);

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

public sealed record AdminActivityDto(string Month, int Users, int Jobs, int Applications);
public sealed record AdminAnalyticsDto(IReadOnlyList<AdminActivityDto> Months);

public sealed record AdminStatsDto(
    int TotalJobs, int ActiveJobs, int PendingJobs, int TotalUsers, int TotalEmployers, int TotalSeekers, int TotalCategories, int TotalApplications,
    IReadOnlyList<AdminCategoryStatDto> CategoryStats, int OpenJobs)
{
    public static AdminStatsDto From(AdminStats s) => new(
        s.TotalJobs, s.ActiveJobs, s.PendingJobs, s.TotalUsers, s.TotalEmployers, s.TotalSeekers, s.TotalCategories, s.TotalApplications,
        s.CategoryStats.Select(c => new AdminCategoryStatDto(c.Name, c.Icon, c.JobCount)).ToList(), s.OpenJobs);
}

public sealed record AdminUserDto(int Id, string FullName, string Email, [property: WireValues(typeof(UserRole), UserRole.Admin)] string Role, [property: WireValues(typeof(UserStatus))] string Status, string? Company, string? Position, string? CreatedAt, string? TaxCode = null, string? Website = null, bool Verified = false, bool EmailDomainMatch = false, string Version = "")
{
    public static AdminUserDto From(AdminUserRow u) => new(
        u.Id, u.FullName, u.Email, u.Role.ToDb(), u.Status.ToDb(), u.Company, u.Position,
        u.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture),
        u.TaxCode, u.Website, u.Verified, CompanyChecks.EmailMatchesWebsite(u.Email, u.Website), u.Version);
}

public sealed record AdminUserBody(string? FullName, string? Email, string? Role, string? Status, string? Version = null);

public sealed record AdminJobDto(
    int Id, string Title, string Company, string Location, string WorkType, string Level, string? Salary, [property: WireValues(typeof(JobStatus))] string Status,
    string? CreatedAt, string? Deadline, int ApplicationCount, int? CategoryId, string? CategoryName, string? CategoryIcon, string? RejectReason = null, string? ScreeningFlags = null, string Version = "")
{
    public static AdminJobDto From(AdminJobRow j) => new(
        j.Id, j.Title, j.Company, j.Location, j.WorkType, j.Level, j.Salary, j.Status.ToDb(),
        j.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture),
        j.Deadline?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        j.ApplicationCount, j.CategoryId, j.CategoryName, j.CategoryIcon, j.RejectReason, j.ScreeningFlags, j.Version);
}

public sealed record AdminJobBody(string? Status, string? Title, string? Company, string? Location, string? Salary, string? Version = null);

public sealed record AdminCategoryDto(int Id, string Name, string? Icon, string? CreatedAt, int JobCount, string Version = "")
{
    public static AdminCategoryDto From(AdminCategory c) => new(c.Id, c.Name, c.Icon, c.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture), c.JobCount, c.Version);
}

public sealed record CategoryBody(string? Name, string? Icon, string? Version = null);

public sealed record CategoryCreatedDto(int Id);

// ---- inbox + audit ----------------------------------------------------------------------------------------------

/// <summary>The sender's IP address is stored but deliberately not exposed.</summary>
public sealed record ContactMessageDto(int Id, string Name, string Email, string Message, string? CreatedAt, string Status, string? ResolvedAt)
{
    public static ContactMessageDto From(ContactMessageRow m) => new(m.Id, m.Name, m.Email, m.Message, Stamp(m.CreatedAt), m.Status, Stamp(m.ResolvedAt));

    private static string? Stamp(DateTime? at) => at?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
}

public sealed record ContactStatusBody(string? Status);

public sealed record RatingDto(int Id, int Rating, string? Comment, string? CreatedAt, bool Published)
{
    public static RatingDto From(RatingRow r) => new(r.Id, r.Rating, r.Comment, r.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture), r.Published);
}

public sealed record RatingPublicationBody(bool Published);

/// <summary>A published testimonial: no address and no name.</summary>
public sealed record FeaturedRatingDto(int Id, int Rating, string Comment, string? CreatedAt)
{
    public static FeaturedRatingDto From(RatingRow r) => new(r.Id, r.Rating, r.Comment ?? "", r.CreatedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture));
}

public sealed record RatingSummaryDto(int Count, double Average, IReadOnlyList<int> Distribution)
{
    public static RatingSummaryDto From(RatingSummary s) => new(s.Count, s.Average, s.Distribution);
}

public sealed record AuditEntryDto(int Id, int AdminId, string? AdminName, string? AdminEmail, string Action, string TargetType, int? TargetId, string? TargetLabel, string? Details, string CreatedAt)
{
    public static AuditEntryDto From(AuditRow a) => new(
        a.Id, a.AdminId, a.AdminName, a.AdminEmail, a.Action, a.TargetType, a.TargetId, a.TargetLabel, a.Details,
        a.CreatedAt.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture));
}

public sealed record RefreshBody(bool RememberMe);

public sealed record ApplyBody(string? CoverLetter);

public sealed record BulkStatusBody(IReadOnlyList<int>? Ids, string? Status);

public sealed record BulkStatusDto(int Changed, int Skipped);

public sealed record ApplicationNoteBody(string? Note);

public sealed record CandidateEmailBody(string? Subject, string? Message);
