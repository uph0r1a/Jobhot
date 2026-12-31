using JobHot.Application.Abstractions;
using JobHot.Domain;
using JobHot.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Tests;

/// <summary>
/// NEW-106: a search typed without diacritics, with them, or in capitals finds the same job, đ included, and % and _ are ordinary characters.
/// Runs against a real, seeded MariaDB (`bash scripts/reset-db.sh`) when JOBHOT_TEST_DB holds a connection string. Everything is rolled back.
/// </summary>
public sealed class VietnameseSearchTests
{
    [Theory]
    [InlineData("dao tao", null, true)]
    [InlineData("đào tạo", null, true)]
    [InlineData("ĐÀO TẠO", null, true)]
    [InlineData("DAO", null, true)]
    [InlineData("ky thuat dong a", null, true)]
    [InlineData(null, "duong lang", true)]
    [InlineData(null, "Đường Láng", true)]
    [InlineData("dao tao 100%", null, false)]
    [InlineData("dao_tao", null, false)]
    public async Task Keyword_and_location_match_with_and_without_diacritics(string? keyword, string? location, bool found)
    {
        var connection = Environment.GetEnvironmentVariable("JOBHOT_TEST_DB");
        if (string.IsNullOrWhiteSpace(connection)) return;

        var options = new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(connection, ServerVersion.AutoDetect(connection)).Options;
        await using var db = new JobHotDbContext(options);
        await using var tx = await db.Database.BeginTransactionAsync();

        var id = await db.Jobs.Where(j => j.Status == JobStatus.Active && j.DeletedAt == null).Select(j => j.Id).FirstAsync();
        await db.Jobs.Where(j => j.Id == id).ExecuteUpdateAsync(s => s
            .SetProperty(j => j.Title, "Chuyên viên Đào tạo")
            .SetProperty(j => j.Company, "Kỹ thuật Đông Á")
            .SetProperty(j => j.Location, "Đường Láng, Hà Nội")
            .SetProperty(j => j.Deadline, (DateOnly?)null));

        var result = await new EfJobRepository(db, TimeProvider.System).SearchActiveAsync(new JobSearchCriteria(keyword, null, null, location, null, 1, 100), default);

        Assert.Equal(found, result.Items.Any(j => j.Id == id));
        await tx.RollbackAsync();
    }
}
