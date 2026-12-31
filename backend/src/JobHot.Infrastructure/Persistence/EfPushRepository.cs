using System.Security.Cryptography;
using System.Text;
using JobHot.Application.Push;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfPushRepository(JobHotDbContext db) : IPushRepository
{
    public async Task SaveAsync(int userId, string sessionId, PushSubscription subscription, DateTime now, int keep, CancellationToken ct)
    {
        var hash = Hash(subscription.Endpoint);
        await db.PushSubscriptions.Where(p => p.EndpointHash == hash).ExecuteDeleteAsync(ct);
        db.PushSubscriptions.Add(new PushSubscriptionEntity
        {
            UserId = userId, SessionId = sessionId, EndpointHash = hash, Endpoint = subscription.Endpoint,
            P256dh = subscription.P256dh, Auth = subscription.Auth, CreatedAt = now,
        });
        await db.SaveChangesAsync(ct);

        var old = await db.PushSubscriptions.Where(p => p.UserId == userId).OrderByDescending(p => p.Id).Skip(keep).Select(p => p.Id).ToListAsync(ct);
        if (old.Count > 0) await db.PushSubscriptions.Where(p => old.Contains(p.Id)).ExecuteDeleteAsync(ct);
    }

    public async Task<bool> RebindAsync(int userId, string sessionId, string endpoint, CancellationToken ct)
    {
        var hash = Hash(endpoint);
        var mine = db.PushSubscriptions.Where(p => p.EndpointHash == hash && p.UserId == userId);
        if (!await mine.AnyAsync(ct)) return false;
        await mine.ExecuteUpdateAsync(set => set.SetProperty(p => p.SessionId, sessionId), ct);
        return true;
    }

    public Task DeleteAsync(int userId, string endpoint, CancellationToken ct)
    {
        var hash = Hash(endpoint);
        return db.PushSubscriptions.Where(p => p.EndpointHash == hash && p.UserId == userId).ExecuteDeleteAsync(ct);
    }

    public Task DeleteSessionAsync(int userId, string sessionId, CancellationToken ct) =>
        db.PushSubscriptions.Where(p => p.UserId == userId && p.SessionId == sessionId).ExecuteDeleteAsync(ct);

    public Task DeleteEndpointAsync(string endpoint, CancellationToken ct)
    {
        var hash = Hash(endpoint);
        return db.PushSubscriptions.Where(p => p.EndpointHash == hash).ExecuteDeleteAsync(ct);
    }

    public async Task<PushRecipients?> RecipientsAsync(int applicationId, DateTime now, CancellationToken ct)
    {
        var target = await db.Applications.AsNoTracking()
            .Where(a => a.Id == applicationId && a.User.DeletedAt == null && a.User.Status == UserStatus.Active)
            .Select(a => new { a.UserId, a.Job.Title, a.User.Language })
            .FirstOrDefaultAsync(ct);
        if (target is null) return null;

        var subscriptions = await db.PushSubscriptions.AsNoTracking()
            .Where(p => p.UserId == target.UserId && db.Sessions.Any(s => s.FamilyId == p.SessionId && s.UserId == p.UserId && s.RevokedAt == null && s.ExpiresAt > now))
            .Select(p => new PushSubscription(p.Endpoint, p.P256dh, p.Auth))
            .ToListAsync(ct);
        return subscriptions.Count == 0 ? null : new PushRecipients(target.Title, subscriptions, target.Language);
    }

    private static string Hash(string endpoint) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(endpoint)));
}
