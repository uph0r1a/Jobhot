using JobHot.Application.Abstractions;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

/// <summary>Append-only: this class has no method that updates or deletes a row, and neither does the interface (SEC-19).</summary>
internal sealed class EfAuditLog(JobHotDbContext db) : IAuditLog
{
    public async Task RecordAsync(AuditEntry entry, CancellationToken ct)
    {
        db.AdminAudit.Add(new AdminAuditEntity
        {
            AdminId = entry.AdminId,
            Action = entry.Action,
            TargetType = entry.TargetType,
            TargetId = entry.TargetId,
            TargetLabel = entry.TargetLabel,
            Details = entry.Details,
            CreatedAt = entry.CreatedAt,
        });
        await db.SaveChangesAsync(ct);
    }

    public async Task<PagedResult<AuditRow>> ListAsync(AuditQuery query, CancellationToken ct)
    {
        var entries = db.AdminAudit.AsNoTracking();
        if (query.Action is { } action) entries = entries.Where(a => a.Action == action);
        if (query.Search is { } search)
        {
            var pattern = EfHelpers.ContainsPattern(search);
            entries = entries.Where(a =>
                EF.Functions.Like(EF.Functions.Collate(a.Action, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter)
                || EF.Functions.Like(EF.Functions.Collate(a.TargetLabel!, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter)
                || EF.Functions.Like(EF.Functions.Collate(a.Details!, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter)
                || db.Users.Any(u => u.Id == a.AdminId && (EF.Functions.Like(EF.Functions.Collate(u.FullName, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter) || EF.Functions.Like(EF.Functions.Collate(u.Email, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter))));
        }

        var desc = query.Sort?.Descending ?? true;
        var ordered = query.Sort?.Key switch
        {
            "action" => desc ? entries.OrderByDescending(a => a.Action) : entries.OrderBy(a => a.Action),
            "created" => desc ? entries.OrderByDescending(a => a.CreatedAt) : entries.OrderBy(a => a.CreatedAt),
            _ => entries.OrderByDescending(a => a.Id),
        };

        var total = await entries.CountAsync(ct);
        var items = await ordered.ThenByDescending(a => a.Id)
            .Skip((query.Page - 1) * query.PageSize).Take(query.PageSize)
            .Select(a => new AuditRow(
                a.Id,
                a.AdminId,
                db.Users.Where(u => u.Id == a.AdminId).Select(u => u.FullName).FirstOrDefault(),
                db.Users.Where(u => u.Id == a.AdminId).Select(u => u.Email).FirstOrDefault(),
                a.Action, a.TargetType, a.TargetId, a.TargetLabel, a.Details, a.CreatedAt))
            .ToListAsync(ct);

        return new PagedResult<AuditRow>(items, total);
    }
}
