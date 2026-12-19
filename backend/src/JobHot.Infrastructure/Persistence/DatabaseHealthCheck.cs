using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace JobHot.Infrastructure.Persistence;

internal sealed class DatabaseHealthCheck(JobHotDbContext db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default) =>
        await db.Database.CanConnectAsync(cancellationToken)
            ? HealthCheckResult.Healthy()
            : HealthCheckResult.Unhealthy("Database is unreachable."); // details stay in the logs (SEC-13)
}
