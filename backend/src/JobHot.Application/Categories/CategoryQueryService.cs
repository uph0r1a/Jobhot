using JobHot.Application.Abstractions;
using JobHot.Domain;

namespace JobHot.Application.Categories;

public sealed class CategoryQueryService(ICategoryRepository categories)
{
    public Task<IReadOnlyList<CategoryWithCount>> ListAsync(CancellationToken ct) => categories.ListWithActiveCountsAsync(ct);
}
