using JobHot.Application.Account;

namespace JobHot.Harness;

public sealed class FakeAccounts(Store s) : IAccountRepository
{
    public Task<bool> ExtendSessionAsync(int userId, string tokenHash, DateTime now, DateTime expiresAt, DateTime createdAfter, CancellationToken ct) => Task.FromResult(true);
    private readonly List<(int User, SessionRow Row, string Hash)> _sessions = [];
    private readonly Dictionary<int, PendingEmail> _pending = [];

    public Task AddSessionAsync(int userId, SessionRow session, string tokenHash, CancellationToken ct) { lock (s.Gate) _sessions.Add((userId, session, tokenHash)); return Task.CompletedTask; }
    public Task<bool> IsSessionLiveAsync(int userId, string tokenHash, DateTime now, CancellationToken ct) { lock (s.Gate) return Task.FromResult(_sessions.Any(x => x.User == userId && x.Hash == tokenHash)); }
    public Task<IReadOnlyList<SessionRow>> ListSessionsAsync(int userId, DateTime now, CancellationToken ct) { lock (s.Gate) return Task.FromResult<IReadOnlyList<SessionRow>>(_sessions.Where(x => x.User == userId).Select(x => x.Row).ToList()); }
    public Task RevokeSessionsAsync(int userId, string? onlyId, string? exceptId, DateTime now, CancellationToken ct)
    {
        lock (s.Gate) _sessions.RemoveAll(x => x.User == userId && (onlyId is null || x.Row.Id == onlyId) && x.Row.Id != exceptId);
        return Task.CompletedTask;
    }

    public Task ReplaceEmailChangeAsync(int userId, string email, string codeHash, DateTime now, DateTime expires, CancellationToken ct) { lock (s.Gate) _pending[userId] = new(email, codeHash, 0); return Task.CompletedTask; }
    public Task<PendingEmail?> FindEmailChangeAsync(int userId, DateTime now, CancellationToken ct) { lock (s.Gate) return Task.FromResult(_pending.GetValueOrDefault(userId)); }
    public Task RecordEmailChangeFailureAsync(int userId, CancellationToken ct) { lock (s.Gate) _pending[userId] = _pending[userId] with { Attempts = _pending[userId].Attempts + 1 }; return Task.CompletedTask; }
    public Task<bool> ApplyEmailChangeAsync(int userId, string email, DateTime now, CancellationToken ct)
    {
        lock (s.Gate)
        {
            var i = s.Users.FindIndex(u => u.Id == userId);
            s.Users[i] = s.Users[i] with { Email = email };
            _pending.Remove(userId);
            return Task.FromResult(true);
        }
    }

    public Task<IReadOnlyDictionary<string, object?>> ExportAsync(int userId, CancellationToken ct)
    {
        lock (s.Gate) return Task.FromResult<IReadOnlyDictionary<string, object?>>(new Dictionary<string, object?> { ["account"] = new { s.Users.First(u => u.Id == userId).Email } });
    }

    public Task<IReadOnlyList<string>> EraseAsync(int userId, DateTime now, CancellationToken ct)
    {
        lock (s.Gate)
        {
            s.Users.RemoveAll(u => u.Id == userId);
            _sessions.RemoveAll(x => x.User == userId);
        }

        return Task.FromResult<IReadOnlyList<string>>([]);
    }
}
