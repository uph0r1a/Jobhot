using JobHot.Application.Abstractions;

namespace JobHot.Application.Tests;

public sealed class JobPagingTests
{
    [Theory]
    [InlineData(null, 0L)]
    [InlineData(1, 0L)]
    [InlineData(2, 100L)]
    [InlineData(int.MaxValue, 214748364600L)]
    public void OffsetDoesNotWrap(int? page, long expected)
    {
        var criteria = new JobSearchCriteria(Page: page, PageSize: 100);
        Assert.Equal(expected, criteria.Offset);
    }
}
