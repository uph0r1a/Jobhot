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

    public async Task<PagedResult<CategoryWithCount>> ListPageAsync(int page, int pageSize, CancellationToken ct)
    {
        var total = await db.Categories.CountAsync(ct);
        var items = await db.Categories.AsNoTracking()
            .OrderBy(c => c.Name).ThenBy(c => c.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(c => new CategoryWithCount(c.Id, c.Name, c.Icon, c.Jobs.Count(j => j.Status == JobStatus.Active && j.DeletedAt == null)))
            .ToListAsync(ct);

        return new PagedResult<CategoryWithCount>(items, total);
    }
}
