using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfMessageRepository(JobHotDbContext db) : IMessageRepository
{
    // NEW-236: a deleted posting stays visible (the history is the applicant's too); SendAsync refuses to add to it.
    private IQueryable<ApplicationEntity> Visible(int userId) => db.Applications.AsNoTracking().Where(a =>
        a.Status != ApplicationStatus.Withdrawn && a.Job.Employer != null &&
        a.User.DeletedAt == null && a.User.Status == UserStatus.Active && a.User.Role == UserRole.User &&
        a.Job.Employer.User.DeletedAt == null && a.Job.Employer.User.Status == UserStatus.Active &&
        a.Job.Employer.User.Role == UserRole.Employer && (a.UserId == userId || a.Job.Employer.UserId == userId));

    // Most recent activity first; an application with no message yet sorts last. The id breaks ties, so a page is stable.
    private IQueryable<Conversation> Conversations(int userId) =>
        Visible(userId).OrderByDescending(a => db.Messages.Where(m => m.ApplicationId == a.Id && m.EmployerId == a.Job.Employer!.UserId)
            .Max(m => (int?)m.Id)).ThenByDescending(a => a.Id)
        .Select(a => new Conversation(a.Id, a.JobId, a.Job.Title, a.Job.Company,
            a.UserId == userId ? a.Job.Employer!.User.FullName : a.User.FullName,
            db.Messages.Where(m => m.ApplicationId == a.Id && m.EmployerId == a.Job.Employer!.UserId)
                .OrderByDescending(m => m.Id).Select(m => m.Body).FirstOrDefault(),
            db.Messages.Where(m => m.ApplicationId == a.Id && m.EmployerId == a.Job.Employer!.UserId)
                .OrderByDescending(m => m.Id).Select(m => (DateTime?)m.SentAt).FirstOrDefault(),
            db.Messages.Where(m => m.ApplicationId == a.Id && m.EmployerId == a.Job.Employer!.UserId)
                .Count(m => !m.Seen && m.SenderId != userId),
            a.Job.DeletedAt != null));

    public Task<List<Conversation>> ListAsync(int userId, CancellationToken ct) => Conversations(userId).ToListAsync(ct);

    public async Task<PagedResult<Conversation>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct)
    {
        var total = await Visible(userId).CountAsync(ct);
        var items = await Conversations(userId).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);

        return new PagedResult<Conversation>(items, total);
    }

    private Task<int?> Owner(int userId, int applicationId, CancellationToken ct) => Visible(userId)
        .Where(a => a.Id == applicationId).Select(a => (int?)a.Job.Employer!.UserId).SingleOrDefaultAsync(ct);

    public async Task<List<ChatMessage>?> HistoryAsync(int userId, int applicationId, int? before, CancellationToken ct)
    {
        var owner = await Owner(userId, applicationId, ct);
        if (owner == null) return null;
        return await db.Messages.Where(m => m.ApplicationId == applicationId && m.EmployerId == owner && (before == null || m.Id < before))
            .OrderByDescending(m => m.Id).Take(50)
            .Select(m => new ChatMessage(m.Id, m.Body, m.SentAt, m.SenderId == userId, m.Seen)).ToListAsync(ct);
    }

    public async Task<SendOutcome> SendAsync(int userId, int applicationId, string body, CancellationToken ct)
    {
        var owner = await Owner(userId, applicationId, ct);
        if (owner == null) return SendOutcome.NotFound;
        if (await Visible(userId).AnyAsync(a => a.Id == applicationId && a.Job.DeletedAt != null, ct)) return SendOutcome.Closed;
        db.Messages.Add(new MessageEntity { ApplicationId = applicationId, EmployerId = owner.Value,
            SenderId = userId, Body = body, SentAt = DateTime.UtcNow });
        await db.SaveChangesAsync(ct);
        return SendOutcome.Sent;
    }

    public async Task<bool> ReadAsync(int userId, int applicationId, int through, CancellationToken ct)
    {
        var owner = await Owner(userId, applicationId, ct);
        if (owner == null) return false;
        await db.Messages.Where(m => m.ApplicationId == applicationId && m.EmployerId == owner && !m.Seen &&
            m.SenderId != userId && m.Id <= through).ExecuteUpdateAsync(update => update.SetProperty(m => m.Seen, true), ct);
        return true;
    }
}
