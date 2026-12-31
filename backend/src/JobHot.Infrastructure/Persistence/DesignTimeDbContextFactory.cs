using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace JobHot.Infrastructure.Persistence;

/// <summary>
/// PRAC-22: how <c>dotnet ef</c> builds the context, without the API's configuration. Adding a migration or writing its script does not
/// connect; <c>ConnectionStrings__JobHot</c> is only needed for commands that do.
/// </summary>
internal sealed class DesignTimeDbContextFactory : IDesignTimeDbContextFactory<JobHotDbContext>
{
    public JobHotDbContext CreateDbContext(string[] args)
    {
        var connectionString = Environment.GetEnvironmentVariable("ConnectionStrings__JobHot") ?? "Server=localhost;Database=jobhot_ef;User=root";

        // The same pinned server version as DependencyInjection.
        var options = new DbContextOptionsBuilder<JobHotDbContext>().UseMySql(connectionString, ServerVersion.Parse("10.11.0-mariadb")).Options;
        return new JobHotDbContext(options);
    }
}
