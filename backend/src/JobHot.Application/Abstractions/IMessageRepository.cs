namespace JobHot.Application.Abstractions;

public record Conversation(int Id, int JobId, string Title, string Company, string Name, string? Preview, DateTime? LastAt, int Unread);
public record ChatMessage(int Id, string Body, DateTime SentAt, bool Mine, bool Seen);

public interface IMessageRepository
{
    Task<List<Conversation>> ListAsync(int userId, CancellationToken ct);

    /// <summary>One page of the inbox, most recent activity first (conversations with no message last), with the total (API-01).</summary>
    Task<PagedResult<Conversation>> ListPageAsync(int userId, int page, int pageSize, CancellationToken ct);
    Task<List<ChatMessage>?> HistoryAsync(int userId, int applicationId, int? before, CancellationToken ct);
    Task<bool> SendAsync(int userId, int applicationId, string body, CancellationToken ct);
    Task<bool> ReadAsync(int userId, int applicationId, int through, CancellationToken ct);
}
