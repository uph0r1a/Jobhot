using System.Globalization;
using JobHot.Domain;

namespace JobHot.Api.Legacy;

/// <summary>Maps domain objects to the exact snake_case shapes the PHP endpoints returned.</summary>
public static class LegacyMapper
{
    private static string? Date(DateOnly? value) => value?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static string? DateTimeText(DateTime? value) => value?.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture);

    /// <summary><c>get-jobs</c> returned <c>j.*</c> plus the category name and icon; <c>get-job</c> returned the bare row.</summary>
    public static Dictionary<string, object?> Job(Job job, bool withCategory)
    {
        var row = new Dictionary<string, object?>
        {
            ["id"] = job.Id,
            ["employer_id"] = job.EmployerId,
            ["category_id"] = job.CategoryId,
            ["title"] = job.Title,
            ["company"] = job.Company,
            ["logo"] = job.Logo,
            ["location"] = job.Location,
            ["work_type"] = job.WorkType,
            ["level"] = job.Level,
            ["salary"] = job.Salary,
            ["salary_min"] = job.SalaryMin,
            ["salary_max"] = job.SalaryMax,
            ["salary_currency"] = job.SalaryCurrency,
            ["salary_negotiable"] = job.SalaryNegotiable ? 1 : 0,
            ["description"] = job.Description,
            ["requirements"] = job.Requirements,
            ["benefits"] = job.Benefits,
            ["responsibilities"] = job.Responsibilities,
            ["quantity"] = job.Quantity,
            ["gender"] = job.Gender,
            ["experience"] = job.Experience,
            ["company_website"] = job.CompanyWebsite,
            ["company_size"] = job.CompanySize,
            ["company_field"] = job.CompanyField,
            ["company_address"] = job.CompanyAddress,
            ["company_description"] = job.CompanyDescription,
            ["applicants"] = job.Applicants,
            ["deadline"] = Date(job.Deadline),
            ["status"] = job.Status.ToDb(),
            ["created_at"] = DateTimeText(job.CreatedAt),
        };

        if (withCategory)
        {
            row["category_name"] = job.CategoryName;
            row["category_icon"] = job.CategoryIcon;
        }

        return row;
    }

    public static Dictionary<string, object?> Related(RelatedJob job) => new()
    {
        ["id"] = job.Id,
        ["title"] = job.Title,
        ["company"] = job.Company,
        ["salary"] = job.Salary,
        ["location"] = job.Location,
    };

    public static Dictionary<string, object?> Category(CategoryWithCount category) => new()
    {
        ["label"] = category.Name,
        ["icon"] = category.Icon,
        ["count"] = category.Count,
    };

    /// <summary>PHP: <c>max(0, (int)((strtotime(deadline) - time()) / 86400))</c>, i.e. whole days from now to midnight at the start of the deadline day.</summary>
    private static int DaysLeft(DateOnly? deadline)
    {
        if (deadline is null) return 0;

        var midnight = new DateTimeOffset(deadline.Value.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        return Math.Max(0, (int)((midnight - DateTimeOffset.UtcNow).TotalSeconds / 86400));
    }

    /// <summary><c>get-saved-jobs</c> rows: <c>id</c> is the JOB id (PHP overwrote the saved-row id), plus a computed <c>daysLeft</c>.</summary>
    public static Dictionary<string, object?> Saved(SavedJob job) => new()
    {
        ["id"] = job.JobId,
        ["job_id"] = job.JobId,
        ["saved_at"] = DateTimeText(job.SavedAt),
        ["title"] = job.Title,
        ["company"] = job.Company,
        ["location"] = job.Location,
        ["salary"] = job.Salary,
        ["work_type"] = job.WorkType,
        ["level"] = job.Level,
        ["logo"] = job.Logo,
        ["deadline"] = Date(job.Deadline),
        ["daysLeft"] = DaysLeft(job.Deadline),
    };

    public static Dictionary<string, object?> Applied(AppliedJob job) => new()
    {
        ["id"] = job.Id,
        ["job_id"] = job.JobId,
        ["status"] = job.Status.ToDb(),
        ["applied_at"] = DateTimeText(job.AppliedAt),
        ["title"] = job.Title,
        ["company"] = job.Company,
        ["location"] = job.Location,
        ["salary"] = job.Salary,
        ["logo"] = job.Logo,
    };

    public static Dictionary<string, object?> Profile(SeekerProfile p) => new()
    {
        ["id"] = p.Id,
        ["full_name"] = p.FullName,
        ["email"] = p.Email,
        ["phone"] = p.Phone,
        ["dob"] = Date(p.Dob),
        ["gender"] = p.Gender,
        ["address"] = p.Address,
        ["position"] = p.Position,
        ["experience"] = p.Experience,
        ["skills"] = p.Skills,
        ["industry"] = p.Industry,
        ["bio"] = p.Bio,
        ["education"] = p.Education,
        ["avatar"] = p.Avatar,
        ["cv_name"] = p.CvName,
    };

    /// <summary><c>update-profile</c> returned only these fields.</summary>
    public static Dictionary<string, object?> ProfileUpdated(SeekerProfile p) => new()
    {
        ["name"] = p.FullName,
        ["email"] = p.Email,
        ["avatar"] = p.Avatar,
        ["industry"] = p.Industry,
        ["position"] = p.Position,
        ["cv_name"] = p.CvName,
    };

    // ---- administration (shapes of the PHP admin-* actions, plus the two counters PHP left out) ---------------------
    public static Dictionary<string, object?> AdminStats(AdminStats stats) => new()
    {
        ["totalJobs"] = stats.TotalJobs,
        ["activeJobs"] = stats.ActiveJobs,
        ["pendingJobs"] = stats.PendingJobs,
        ["totalUsers"] = stats.TotalUsers,
        ["totalEmployers"] = stats.TotalEmployers,
        ["totalSeekers"] = stats.TotalSeekers,
        ["totalCategories"] = stats.TotalCategories,
        ["totalApplications"] = stats.TotalApplications,
        ["categoryStats"] = stats.CategoryStats.Select(c => new Dictionary<string, object?> { ["name"] = c.Name, ["icon"] = c.Icon, ["job_count"] = c.JobCount }).ToList(),
    };

    public static Dictionary<string, object?> AdminUser(AdminUserRow user) => new()
    {
        ["id"] = user.Id,
        ["full_name"] = user.FullName,
        ["email"] = user.Email,
        ["role"] = user.Role.ToDb(),
        ["status"] = user.Status.ToDb(),
        ["company"] = user.Company,
        ["position"] = user.Position,
        ["created_at"] = DateTimeText(user.CreatedAt),
    };

    /// <summary>PHP's <c>applicants</c> column was never updated; here it is the real number of applications.</summary>
    public static Dictionary<string, object?> AdminJob(AdminJobRow job) => new()
    {
        ["id"] = job.Id,
        ["title"] = job.Title,
        ["company"] = job.Company,
        ["location"] = job.Location,
        ["work_type"] = job.WorkType,
        ["level"] = job.Level,
        ["salary"] = job.Salary,
        ["status"] = job.Status.ToDb(),
        ["created_at"] = DateTimeText(job.CreatedAt),
        ["deadline"] = Date(job.Deadline),
        ["applicants"] = job.ApplicationCount,
        ["category_id"] = job.CategoryId,
        ["category_name"] = job.CategoryName,
        ["category_icon"] = job.CategoryIcon,
    };

    public static Dictionary<string, object?> AdminCategory(AdminCategory category) => new()
    {
        ["id"] = category.Id,
        ["name"] = category.Name,
        ["icon"] = category.Icon,
        ["created_at"] = DateTimeText(category.CreatedAt),
        ["job_count"] = category.JobCount,
    };
}
