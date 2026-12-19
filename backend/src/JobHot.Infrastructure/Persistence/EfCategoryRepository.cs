using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfCategoryRepository(JobHotDbContext db) : ICategoryRepository
{
    public async Task<IReadOnlyList<CategoryWithCount>> ListWithActiveCountsAsync(CancellationToken ct) =>
        await db.Categories.AsNoTracking()
            .OrderBy(c => c.Name)
            .Select(c => new CategoryWithCount(c.Id, c.Name, c.Icon, c.Jobs.Count(j => j.Status == JobStatus.Active && j.DeletedAt == null)))
            .ToListAsync(ct);
}
