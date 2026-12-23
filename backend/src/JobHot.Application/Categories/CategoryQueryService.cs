using JobHot.Application.Abstractions;
using JobHot.Domain;

namespace JobHot.Application.Categories;

public sealed class CategoryQueryService(ICategoryRepository categories)
{
    public Task<IReadOnlyList<CategoryWithCount>> ListAsync(CancellationToken ct) => categories.ListWithActiveCountsAsync(ct);

    /// <summary>The public list, paged (API-01). The default page of 50 holds every category there is today; a client that needs all of them follows <c>total</c>.</summary>
    public Task<PagedResult<CategoryWithCount>> ListPageAsync(int page, int pageSize, CancellationToken ct) => categories.ListPageAsync(page, pageSize, ct);
}
