using JobHot.Application.Abstractions;
using JobHot.Application.Files;
using JobHot.Domain;

namespace JobHot.Application.Tests;

/// <summary>A clock the test moves by hand.</summary>
internal sealed class FakeClock(DateTimeOffset start) : TimeProvider
{
    private DateTimeOffset _now = start;

    public override DateTimeOffset GetUtcNow() => _now;

    public void Advance(TimeSpan by) => _now += by;
}

internal sealed class FakeHasher : IHasher
{
    // Deliberately not the identity function: a test that finds a raw secret in storage means the service forgot to hash it.
    public string Hash(string purpose, string value) => $"h[{purpose}]({value.Length}):{string.Concat(value.Reverse())}";
}

internal sealed class FakeSecrets : ISecretGenerator
{
    private int _otps;
    private int _tokens;

    public string NewOtp() => (123456 + _otps++).ToString("D6", System.Globalization.CultureInfo.InvariantCulture);

    public string NewToken() => "token-" + (++_tokens);
}

internal sealed class FakePasswords : IPasswordService
{
    public string Hash(string password) => "hash:" + password;

    public bool Verify(string password, string hash) => hash == "hash:" + password || hash == "old:" + password;

    public bool NeedsRehash(string hash) => hash.StartsWith("old:", StringComparison.Ordinal);
}

internal sealed class FakeEmail : IEmailSender
{
    public List<(string To, string Code)> Codes { get; } = [];

    public int Welcomes { get; private set; }

    public Task SendWelcomeAsync(string toEmail, string toName, CancellationToken ct)
    {
        Welcomes++;
        return Task.CompletedTask;
    }

    public Task SendPasswordResetCodeAsync(string toEmail, string code, CancellationToken ct)
    {
        Codes.Add((toEmail, code));
        return Task.CompletedTask;
    }
}

/// <summary>Only the members the services under test call; everything else is a test bug.</summary>
internal sealed class FakeUsers : IUserRepository
{
    public List<User> Users { get; } = [];

    public Dictionary<string, string> PasswordUpdates { get; } = [];

    public Dictionary<string, DateTime> PasswordChangedAt { get; } = [];

    public Task<User?> FindByEmailAsync(string email, CancellationToken ct) =>
        Task.FromResult(Users.FirstOrDefault(u => string.Equals(u.Email, email, StringComparison.OrdinalIgnoreCase)));

    public bool FailUpgrade { get; set; }

    public List<(int Id, string Current, string New)> HashUpgrades { get; } = [];

    public Task<bool> UpgradePasswordHashAsync(int id, string currentHash, string newHash, CancellationToken ct)
    {
        if (FailUpgrade) throw new InvalidOperationException("database is down");
        var i = Users.FindIndex(u => u.Id == id && u.PasswordHash == currentHash);
        if (i < 0) return Task.FromResult(false);
        Users[i] = Users[i] with { PasswordHash = newHash };
        HashUpgrades.Add((id, currentHash, newHash));
        return Task.FromResult(true);
    }

    public Task<bool> SetPasswordAsync(string email, string passwordHash, DateTime changedAtUtc, CancellationToken ct)
    {
        var exists = Users.Any(u => string.Equals(u.Email, email, StringComparison.OrdinalIgnoreCase));
        if (exists)
        {
            PasswordUpdates[email] = passwordHash;
            PasswordChangedAt[email] = changedAtUtc;
        }

        return Task.FromResult(exists);
    }

    public Task<AccountState?> GetAccountStateAsync(int id, CancellationToken ct)
    {
        var user = Users.FirstOrDefault(u => u.Id == id);
        if (user is null) return Task.FromResult<AccountState?>(null);

        DateTime? changed = PasswordChangedAt.TryGetValue(user.Email, out var at) ? at : null;
        return Task.FromResult<AccountState?>(new AccountState(user.Id, user.Role, user.Status, changed));
    }

    public Task<User?> FindByIdAsync(int id, CancellationToken ct) => throw new NotSupportedException();

    public Task<bool> EmailExistsAsync(string email, CancellationToken ct) =>
        Task.FromResult(Users.Any(u => string.Equals(u.Email, email, StringComparison.OrdinalIgnoreCase)));

    /// <summary>When set, <see cref="CreateAsync"/> behaves as if another request took the e-mail a moment earlier (the unique-key race).</summary>
    public bool LoseCreateRace { get; set; }
    public List<NewUser> Created { get; } = [];

    public Task<int?> CreateAsync(NewUser user, CancellationToken ct)
    {
        if (LoseCreateRace) return Task.FromResult<int?>(null);
        Created.Add(user);

        var id = Users.Count == 0 ? 1 : Users.Max(u => u.Id) + 1;
        Users.Add(new User(id, user.FullName, user.Email, user.PasswordHash, user.Role, UserStatus.Active, user.Industry, user.Company, user.AvatarFile is null ? null : AvatarUrl.For(user.AvatarFile.StorageKey)));
        return Task.FromResult<int?>(id);
    }

    public Task<SeekerProfile?> GetSeekerProfileAsync(int id, CancellationToken ct)
    {
        var u = Users.FirstOrDefault(x => x.Id == id);
        return Task.FromResult<SeekerProfile?>(u is null ? null : new SeekerProfile(u.Id, u.FullName, u.Email, null, null, null, null, null, null, null, u.Industry, null, null, u.Avatar, null));
    }

    public Task<bool> EmailUsedByOtherAsync(string email, int exceptUserId, CancellationToken ct) => throw new NotSupportedException();

    public Task<bool> UpdateSeekerProfileAsync(int id, SeekerProfileUpdate update, CancellationToken ct) => throw new NotSupportedException();
}

/// <summary>Same rules as the SQL in EfPasswordResetRepository: every "Try…" is a conditional, atomic write.</summary>
internal sealed class FakeResets : IPasswordResetRepository
{
    public List<PasswordResetRecord> Rows { get; } = [];

    private int _nextId = 1;

    private void Replace(int id, Func<PasswordResetRecord, PasswordResetRecord> change)
    {
        var index = Rows.FindIndex(r => r.Id == id);
        Rows[index] = change(Rows[index]);
    }

    public Task<PasswordResetRecord?> FindLatestAsync(string email, CancellationToken ct) =>
        Task.FromResult(Rows.Where(r => Same(r.Email, email)).OrderByDescending(r => r.Id).FirstOrDefault());

    public Task<int> CountSinceAsync(string email, DateTime sinceUtc, CancellationToken ct) =>
        Task.FromResult(Rows.Count(r => Same(r.Email, email) && r.CreatedAt >= sinceUtc));

    public Task CreateAsync(NewPasswordReset reset, CancellationToken ct)
    {
        CloseAllAsync(reset.Email, reset.CreatedAt, ct);
        Rows.Add(new PasswordResetRecord(_nextId++, reset.Email, reset.OtpHash, reset.OtpExpiresAt, 0, null, null, null, null, reset.CreatedAt));
        return Task.CompletedTask;
    }

    public Task<PasswordResetRecord?> FindOpenOtpAsync(string email, DateTime nowUtc, CancellationToken ct) =>
        Task.FromResult(Rows.Where(r => Same(r.Email, email) && r.UsedAt is null && r.VerifiedAt is null && r.OtpExpiresAt > nowUtc).OrderByDescending(r => r.Id).FirstOrDefault());

    public Task<int> RecordFailedAttemptAsync(int id, CancellationToken ct)
    {
        Replace(id, r => r with { Attempts = r.Attempts + 1 });
        return Task.FromResult(Rows.First(r => r.Id == id).Attempts);
    }

    public Task CloseAsync(int id, DateTime nowUtc, CancellationToken ct)
    {
        Replace(id, r => r.UsedAt is null ? r with { UsedAt = nowUtc } : r);
        return Task.CompletedTask;
    }

    public Task<bool> TryMarkVerifiedAsync(int id, string resetTokenHash, DateTime resetExpiresAt, DateTime nowUtc, CancellationToken ct)
    {
        var row = Rows.First(r => r.Id == id);
        if (row.UsedAt is not null || row.VerifiedAt is not null || row.OtpExpiresAt <= nowUtc) return Task.FromResult(false);

        Replace(id, r => r with { VerifiedAt = nowUtc, ResetTokenHash = resetTokenHash, ResetExpiresAt = resetExpiresAt });
        return Task.FromResult(true);
    }

    public Task<PasswordResetRecord?> FindByResetTokenAsync(string resetTokenHash, CancellationToken ct) =>
        Task.FromResult(Rows.FirstOrDefault(r => r.ResetTokenHash == resetTokenHash));

    public Task<bool> TryConsumeAsync(int id, DateTime nowUtc, CancellationToken ct)
    {
        var row = Rows.First(r => r.Id == id);
        if (row.UsedAt is not null) return Task.FromResult(false);

        Replace(id, r => r with { UsedAt = nowUtc });
        return Task.FromResult(true);
    }

    public Task CloseAllAsync(string email, DateTime nowUtc, CancellationToken ct)
    {
        foreach (var row in Rows.Where(r => Same(r.Email, email) && r.UsedAt is null).ToList()) Replace(row.Id, r => r with { UsedAt = nowUtc });
        return Task.CompletedTask;
    }

    private static bool Same(string left, string right) => string.Equals(left, right, StringComparison.OrdinalIgnoreCase);
}

/// <summary>Records what the service asked for and answers with a configurable outcome.</summary>
internal sealed class FakeAdmin : IAdminRepository
{
    public AdminOutcome Outcome { get; set; } = AdminOutcome.Done;

    public int? CreatedCategoryId { get; set; } = 7;

    public AdminUserQuery? LastUserQuery { get; private set; }

    public AdminJobQuery? LastJobQuery { get; private set; }

    public AdminUserUpdate? LastUserUpdate { get; private set; }

    public AdminJobUpdate? LastJobUpdate { get; private set; }

    public (string Name, string Icon)? LastCategory { get; private set; }

    public int Calls { get; private set; }

    public string? Label { get; set; } = "snapshot";

    public string? LastSearch { get; private set; }

    public int? LastRating { get; private set; }

    public int LastPage { get; private set; }

    public int LastPageSize { get; private set; }

    public Task<string?> DescribeUserAsync(int id, CancellationToken ct) => Task.FromResult(Label);

    public Task<string?> DescribeJobAsync(int id, CancellationToken ct) => Task.FromResult(Label);

    public Task<string?> DescribeCategoryAsync(int id, CancellationToken ct) => Task.FromResult(Label);

    public Task<PagedResult<ContactMessageRow>> ListContactMessagesAsync(string? search, int page, int pageSize, CancellationToken ct)
    {
        LastSearch = search;
        LastPage = page;
        LastPageSize = pageSize;
        return Task.FromResult(new PagedResult<ContactMessageRow>([], 0));
    }

    public Task<RatingSummary> GetRatingSummaryAsync(CancellationToken ct) => Task.FromResult(new RatingSummary(0, 0, [0, 0, 0, 0, 0]));

    public Task<PagedResult<RatingRow>> ListRatingsAsync(int? rating, int page, int pageSize, CancellationToken ct)
    {
        LastRating = rating;
        LastPage = page;
        LastPageSize = pageSize;
        return Task.FromResult(new PagedResult<RatingRow>([], 0));
    }

    public Task<AdminStats> GetStatsAsync(CancellationToken ct) => throw new NotSupportedException();

    public Task<PagedResult<AdminUserRow>> ListUsersAsync(AdminUserQuery query, CancellationToken ct)
    {
        LastUserQuery = query;
        return Task.FromResult(new PagedResult<AdminUserRow>([], 0));
    }

    public Task<AdminOutcome> UpdateUserAsync(int id, AdminUserUpdate update, CancellationToken ct)
    {
        Calls++;
        LastUserUpdate = update;
        return Task.FromResult(Outcome);
    }

    public Task<AdminOutcome> DeleteUserAsync(int id, CancellationToken ct)
    {
        Calls++;
        return Task.FromResult(Outcome);
    }

    public Task<PagedResult<AdminJobRow>> ListJobsAsync(AdminJobQuery query, CancellationToken ct)
    {
        LastJobQuery = query;
        return Task.FromResult(new PagedResult<AdminJobRow>([], 0));
    }

    public Task<AdminOutcome> UpdateJobAsync(int id, AdminJobUpdate update, CancellationToken ct)
    {
        Calls++;
        LastJobUpdate = update;
        return Task.FromResult(Outcome);
    }

    public Task<AdminOutcome> ApproveJobAsync(int id, CancellationToken ct)
    {
        Calls++;
        return Task.FromResult(Outcome);
    }

    public Task<AdminOutcome> DeleteJobAsync(int id, CancellationToken ct)
    {
        Calls++;
        return Task.FromResult(Outcome);
    }

    public Task<IReadOnlyList<AdminCategory>> ListCategoriesAsync(CancellationToken ct) => throw new NotSupportedException();
    public Task<PagedResult<AdminCategory>> ListCategoriesPageAsync(int page, int pageSize, CancellationToken ct) => throw new NotSupportedException();

    public Task<int?> AddCategoryAsync(string name, string icon, CancellationToken ct)
    {
        Calls++;
        LastCategory = (name, icon);
        return Task.FromResult(CreatedCategoryId);
    }

    public Task<AdminOutcome> UpdateCategoryAsync(int id, string name, string icon, CancellationToken ct)
    {
        Calls++;
        LastCategory = (name, icon);
        return Task.FromResult(Outcome);
    }

    public Task<AdminOutcome> DeleteCategoryAsync(int id, CancellationToken ct)
    {
        Calls++;
        return Task.FromResult(Outcome);
    }
}

internal sealed class FakeAudit : IAuditLog
{
    public List<AuditEntry> Entries { get; } = [];

    public AuditQuery? LastQuery { get; private set; }

    public Task RecordAsync(AuditEntry entry, CancellationToken ct)
    {
        Entries.Add(entry);
        return Task.CompletedTask;
    }

    public Task<PagedResult<AuditRow>> ListAsync(AuditQuery query, CancellationToken ct)
    {
        LastQuery = query;
        return Task.FromResult(new PagedResult<AuditRow>([], 0));
    }
}
