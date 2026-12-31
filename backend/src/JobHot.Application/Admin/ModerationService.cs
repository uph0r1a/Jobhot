using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Admin;

public sealed record JobReport(int Id, int JobId, string Title, string Company, string ReporterEmail, string Reason, DateTime CreatedAt);

public sealed record DayCount(string Day, int Count);

public sealed record CategoryCount(string Name, int Jobs);

public sealed record Insights(IReadOnlyList<DayCount> ApplicationsPerDay, IReadOnlyList<CategoryCount> TopCategories);

public interface IModerationRepository
{
    /// <summary>False when the job is not public. A second report by the same person changes nothing and is true.</summary>
    Task<bool> AddReportAsync(int userId, int jobId, string reason, DateTime now, CancellationToken ct);
    /// <summary>Unresolved reports on jobs that still exist, oldest first.</summary>
    Task<PagedResult<JobReport>> ListReportsAsync(int page, int pageSize, CancellationToken ct);
    /// <summary>The job id of the report that was closed, or null if it was not open.</summary>
    Task<int?> ResolveAsync(int reportId, DateTime now, CancellationToken ct);
    Task<IReadOnlyList<DateTime>> ApplicationTimesSinceAsync(DateTime since, CancellationToken ct);
    Task<IReadOnlyList<CategoryCount>> TopCategoriesAsync(int limit, CancellationToken ct);
}

/// <summary>FEAT-10: job reports and the two figures the dashboard was missing.</summary>
public sealed class ModerationService(IModerationRepository repository, IAuditLog audit, TimeProvider clock)
{
    public const int Days = 30;
    public const int MaxReason = 500;

    public async Task<Error?> ReportAsync(int userId, int jobId, string? reason, CancellationToken ct)
    {
        var text = (reason ?? "").Trim().Normalize(NormalizationForm.FormC);
        if (text.Length is 0 or > MaxReason) return new(ErrorKind.Validation, "report.reason", $"Lý do phải có từ 1 đến {MaxReason} ký tự.");
        return await repository.AddReportAsync(userId, jobId, text, clock.GetUtcNow().UtcDateTime, ct)
            ? null
            : new(ErrorKind.NotFound, "job.not_found", "Không tìm thấy công việc.");
    }

    public Task<PagedResult<JobReport>> ListReportsAsync(int page, int pageSize, CancellationToken ct) =>
        repository.ListReportsAsync(Math.Max(1, page), Math.Clamp(pageSize, 1, 100), ct);

    public async Task<Error?> DismissAsync(int adminId, int reportId, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        if (await repository.ResolveAsync(reportId, now, ct) is not { } jobId)
            return new(ErrorKind.NotFound, "report.not_found", "Báo cáo không còn chờ xử lý.");
        await audit.RecordAsync(new AuditEntry(adminId, "report.dismiss", "job", jobId, null, null, now), ct);
        return null;
    }

    public Task RecordLogoRemovedAsync(int adminId, int userId, CancellationToken ct) =>
        audit.RecordAsync(new AuditEntry(adminId, "user.logo_remove", "user", userId, null, null, clock.GetUtcNow().UtcDateTime), ct);

    public async Task<Insights> InsightsAsync(CancellationToken ct)
    {
        var today = (clock.GetUtcNow().UtcDateTime + JobCalendar.Offset).Date;
        var first = today.AddDays(1 - Days);
        var perDay = (await repository.ApplicationTimesSinceAsync(first - JobCalendar.Offset, ct))
            .GroupBy(time => (time + JobCalendar.Offset).Date).ToDictionary(g => g.Key, g => g.Count());
        var days = Enumerable.Range(0, Days).Select(i => first.AddDays(i))
            .Select(day => new DayCount(day.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), perDay.GetValueOrDefault(day))).ToList();
        return new Insights(days, await repository.TopCategoriesAsync(5, ct));
    }
}
