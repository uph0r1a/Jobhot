using JobHot.Application.Jobs;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfJobSearchRepository(JobHotDbContext db, TimeProvider clock) : IJobSearchRepository
{
    public async Task<IReadOnlyList<SearchRow>> ListOpenAsync(CancellationToken ct)
    {
        var today = JobCalendar.Today(clock);
        return await db.Jobs.AsNoTracking()
            .Where(j => j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today))
            .Select(j => new SearchRow(j.Id, j.Title, j.Company, j.Category == null ? null : j.Category.Name, j.Location, j.WorkType, j.Level, j.WorkMode,
                j.Experience, new[] { j.Description, j.Requirements, j.Responsibilities, j.Benefits }, j.SalaryMin, j.SalaryMax, j.SalaryCurrency,
                j.CreatedAt, j.Deadline))
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<Job>> GetAsync(IReadOnlyList<int> ids, CancellationToken ct)
    {
        // NEW-238: the ids come from an index up to half a minute old, so what is public is checked again here.
        var today = JobCalendar.Today(clock);
        var rows = await db.Jobs.AsNoTracking()
            .Where(j => ids.Contains(j.Id) && j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today)).Select(EfJobRepository.ToListRow).ToListAsync(ct);
        return rows.OrderBy(j => ids.ToList().IndexOf(j.Id)).ToList();
    }
}
