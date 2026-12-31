using System.Security.Cryptography;
using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Jobs;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfAdminRepository(JobHotDbContext db, TimeProvider? clock = null) : IAdminRepository
{
    // ---- overview -------------------------------------------------------------------------------------------------
    public async Task<AdminStats> GetStatsAsync(CancellationToken ct)
    {
        var totalJobs = await db.Jobs.CountAsync(j => j.DeletedAt == null, ct);
        var activeJobs = await db.Jobs.CountAsync(j => j.Status == JobStatus.Active && j.DeletedAt == null, ct);
        var pendingJobs = await db.Jobs.CountAsync(j => j.Status == JobStatus.Pending && j.DeletedAt == null, ct);
        var today = JobCalendar.Today(clock ?? TimeProvider.System);
        var openJobs = await db.Jobs.CountAsync(j => j.Status == JobStatus.Active && j.DeletedAt == null && (j.Deadline == null || j.Deadline >= today), ct);
        var totalUsers = await db.Users.CountAsync(u => u.Role != UserRole.Admin && u.DeletedAt == null, ct);
        var employers = await db.Users.CountAsync(u => u.Role == UserRole.Employer && u.DeletedAt == null, ct);
        var seekers = await db.Users.CountAsync(u => u.Role == UserRole.User && u.DeletedAt == null, ct);
        var categories = await db.Categories.CountAsync(ct);
        var applications = await db.Applications.CountAsync(ct);

        // Order on an anonymous projection: EF Core 9 cannot translate OrderBy over a member of a constructed record that holds a subquery (it answered 500).
        var perCategoryRows = await db.Categories.AsNoTracking()
            .Select(c => new { c.Name, c.Icon, JobCount = c.Jobs.Count(j => j.DeletedAt == null) })
            .OrderByDescending(c => c.JobCount).ThenBy(c => c.Name)
            .ToListAsync(ct);
        var perCategory = perCategoryRows.Select(c => new CategoryStat(c.Name, c.Icon, c.JobCount)).ToList();

        return new AdminStats(totalJobs, activeJobs, pendingJobs, totalUsers, employers, seekers, categories, applications, perCategory, openJobs);
    }

    public async Task<IReadOnlyList<MonthlyCount>> GetMonthlyCountsAsync(DateTime sinceUtc, CancellationToken ct)
    {
        async Task<IEnumerable<MonthlyCount>> Count(ActivityKind kind, IQueryable<DateTime?> times)
        {
            var rows = await times.Where(t => t >= sinceUtc)
                .Select(t => t!.Value + JobCalendar.Offset)
                .GroupBy(t => new { t.Year, t.Month })
                .Select(g => new { g.Key.Year, g.Key.Month, Count = g.Count() })
                .ToListAsync(ct);
            return rows.Select(r => new MonthlyCount(kind, r.Year, r.Month, r.Count));
        }

        // One after the other: a DbContext does not run queries in parallel. Soft-deleted rows still happened, so they count.
        var users = await Count(ActivityKind.Users, db.Users.Where(u => u.Role != UserRole.Admin).Select(u => (DateTime?)u.CreatedAt));
        var jobs = await Count(ActivityKind.Jobs, db.Jobs.Select(j => (DateTime?)j.CreatedAt));
        var applications = await Count(ActivityKind.Applications, db.Applications.Select(a => a.AppliedAt));
        return [.. users, .. jobs, .. applications];
    }

    // ---- users ----------------------------------------------------------------------------------------------------
    public async Task<PagedResult<AdminUserRow>> ListUsersAsync(AdminUserQuery query, CancellationToken ct)
    {
        var users = db.Users.AsNoTracking().Where(u => u.Role != UserRole.Admin && u.DeletedAt == null);

        if (query.Role is { } role) users = users.Where(u => u.Role == role);
        if (query.Status is { } status) users = users.Where(u => u.Status == status);

        if (query.Search is { } search)
        {
            var pattern = EfHelpers.ContainsPattern(search);
            users = users.Where(u => EF.Functions.Like(EF.Functions.Collate(u.FullName, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter) || EF.Functions.Like(EF.Functions.Collate(u.Email, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter));
        }

        var desc = query.Sort?.Descending ?? true;
        var ordered = query.Sort?.Key switch
        {
            "name" => desc ? users.OrderByDescending(u => u.FullName) : users.OrderBy(u => u.FullName),
            "email" => desc ? users.OrderByDescending(u => u.Email) : users.OrderBy(u => u.Email),
            _ => desc ? users.OrderByDescending(u => u.CreatedAt) : users.OrderBy(u => u.CreatedAt),
        };
        ordered = ordered.ThenByDescending(u => u.Id); // a stable order, so pages never overlap
        var rows = ordered.Select(u => new AdminUserRow(u.Id, u.FullName, u.Email, u.Role, u.Status, u.Employer == null ? null : u.Employer.Name, u.Position, u.CreatedAt,
            u.Employer == null ? null : u.Employer.TaxCode, u.Employer == null ? null : u.Employer.Website, u.Employer != null && u.Employer.VerifiedAt != null, u.RowVersion!));

        if (query.Page is not { } page)
        {
            var all = await rows.ToListAsync(ct);
            return new PagedResult<AdminUserRow>(all, all.Count);
        }

        var total = await users.CountAsync(ct);
        var items = await rows.Skip((page - 1) * query.PageSize).Take(query.PageSize).ToListAsync(ct);
        return new PagedResult<AdminUserRow>(items, total);
    }

    public Task<AdminOutcome> UpdateUserAsync(int id, AdminUserUpdate update, CancellationToken ct) =>
        IfUnchangedAsync(update.Version, db.Users.Where(u => u.Id == id && u.DeletedAt == null),
            rows => rows.ExecuteUpdateAsync(set => set.SetProperty(u => u.FullName, u => u.FullName), ct),
            u => u.RowVersion == update.Version, () => WriteUserAsync(id, update, ct), ct);

    private async Task<AdminOutcome> WriteUserAsync(int id, AdminUserUpdate update, CancellationToken ct)
    {
        var target = await db.Users.AsNoTracking().Where(u => u.Id == id && u.DeletedAt == null).Select(u => new AccountState(u.Id, u.Role, u.Status)).FirstOrDefaultAsync(ct);
        if (target is null) return AdminOutcome.NotFound;
        if (target.Role == UserRole.Admin) return AdminOutcome.ProtectedAccount;

        if (update.Email is not null && await db.Users.AnyAsync(u => u.Email == update.Email && u.Id != id, ct)) return AdminOutcome.EmailTaken;

        // "Update without loading" (same pattern as the seeker profile): only the named columns are written, and the
        // multi-megabyte avatar / CV columns are never read.
        var stub = new UserEntity { Id = id };
        db.Users.Attach(stub);
        var entry = db.Entry(stub);

        if (update.FullName is not null)
        {
            stub.FullName = update.FullName;
            entry.Property(nameof(UserEntity.FullName)).IsModified = true;
        }

        if (update.Email is not null)
        {
            stub.Email = update.Email;
            entry.Property(nameof(UserEntity.Email)).IsModified = true;
        }

        if (update.Role is { } role)
        {
            stub.Role = role;
            entry.Property(nameof(UserEntity.Role)).IsModified = true;
        }

        if (update.Status is { } status)
        {
            stub.Status = status;
            entry.Property(nameof(UserEntity.Status)).IsModified = true;
        }

        // An account made an employer needs its company row (patch 004), or it could not name a company or post a job.
        if (update.Role == UserRole.Employer && !await db.Employers.AnyAsync(e => e.UserId == id, ct))
        {
            var now = DateTime.UtcNow;
            db.Employers.Add(new EmployerEntity { UserId = id, CreatedAt = now, UpdatedAt = now });
        }

        try
        {
            await db.SaveChangesAsync(ct);
            return AdminOutcome.Done;
        }
        catch (DbUpdateConcurrencyException)
        {
            return AdminOutcome.NotFound; // deleted between the check and the write
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            return AdminOutcome.EmailTaken; // lost a race for the same address
        }
    }

    public async Task<AdminOutcome> DeleteUserAsync(int id, CancellationToken ct)
    {
        // EnableRetryOnFailure means a hand-made transaction has to run inside the execution strategy.
        var strategy = db.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async () =>
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);

            var target = await db.Users.AsNoTracking().Where(u => u.Id == id && u.DeletedAt == null).Select(u => new AccountState(u.Id, u.Role, u.Status)).FirstOrDefaultAsync(ct);
            if (target is null) return AdminOutcome.NotFound;
            if (target.Role == UserRole.Admin) return AdminOutcome.ProtectedAccount;

            await db.PushSubscriptions.Where(p => p.UserId == id).ExecuteDeleteAsync(ct); // NEW-225

            // Soft delete (patch 004): the row stays, so the account's applications, saved jobs and audit references keep their meaning and the
            // e-mail address is freed (EDGE-37). `suspended` as well, so a token that is still valid is refused at once.
            // The employer's live postings are closed first, in the same transaction, so none is left open without an active owner (NEW-16).
            await db.Jobs.Where(j => j.DeletedAt == null && j.Status != JobStatus.Closed && j.Status != JobStatus.Rejected && db.Employers.Any(e => e.Id == j.CompanyId && e.UserId == id))
                .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.Status, JobStatus.Closed), ct);

            var now = DateTime.UtcNow;
            var deleted = await db.Users.Where(u => u.Id == id && u.Role != UserRole.Admin && u.DeletedAt == null)
                .ExecuteUpdateAsync(setters => setters.SetProperty(u => u.Email, $"deleted-{id}@deleted.invalid").SetProperty(u => u.DeletedAt, (DateTime?)now).SetProperty(u => u.Status, UserStatus.Suspended), ct);
            await transaction.CommitAsync(ct);

            return deleted > 0 ? AdminOutcome.Done : AdminOutcome.NotFound;
        });
    }

    // ---- jobs -----------------------------------------------------------------------------------------------------
    public async Task<PagedResult<AdminJobRow>> ListJobsAsync(AdminJobQuery query, CancellationToken ct)
    {
        var jobs = db.Jobs.AsNoTracking().Where(j => (j.DeletedAt != null) == query.Archived);

        if (query.Status is { } status) jobs = jobs.Where(j => j.Status == status);

        if (query.Search is { } search)
        {
            var pattern = EfHelpers.ContainsPattern(search);
            jobs = jobs.Where(j => EF.Functions.Like(EF.Functions.Collate(j.Title, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter) || EF.Functions.Like(EF.Functions.Collate(j.Company, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter));
        }

        var desc = query.Sort?.Descending ?? true;
        var ordered = query.Sort?.Key switch
        {
            "title" => desc ? jobs.OrderByDescending(j => j.Title) : jobs.OrderBy(j => j.Title),
            "company" => desc ? jobs.OrderByDescending(j => j.Company) : jobs.OrderBy(j => j.Company),
            "applications" => desc ? jobs.OrderByDescending(j => db.Applications.Count(a => a.JobId == j.Id)) : jobs.OrderBy(j => db.Applications.Count(a => a.JobId == j.Id)),
            _ => desc ? jobs.OrderByDescending(j => j.CreatedAt) : jobs.OrderBy(j => j.CreatedAt),
        };
        ordered = ordered.ThenByDescending(j => j.Id);
        var rows = ordered.Select(j => new AdminJobRow(
            j.Id, j.Title, j.Company, j.Location, j.WorkType, j.Level, j.Salary, j.Status, j.CreatedAt, j.Deadline,
            db.Applications.Count(a => a.JobId == j.Id),
            j.CategoryId,
            j.Category == null ? null : j.Category.Name,
            j.Category == null ? null : j.Category.Icon,
            j.RejectReason,
            j.ScreeningFlags,
            j.RowVersion!));

        if (query.Page is not { } page)
        {
            var all = await rows.ToListAsync(ct);
            return new PagedResult<AdminJobRow>(all, all.Count);
        }

        var total = await jobs.CountAsync(ct);
        var items = await rows.Skip((page - 1) * query.PageSize).Take(query.PageSize).ToListAsync(ct);
        return new PagedResult<AdminJobRow>(items, total);
    }

    public Task<AdminOutcome> UpdateJobAsync(int id, AdminJobUpdate update, CancellationToken ct) =>
        IfJobUnchangedAsync(id, update.Version, () => WriteJobAsync(id, update, ct), ct);

    private Task<AdminOutcome> IfJobUnchangedAsync(int id, string? version, Func<Task<AdminOutcome>> write, CancellationToken ct) =>
        IfUnchangedAsync(version, db.Jobs.Where(j => j.Id == id && j.DeletedAt == null),
            rows => rows.ExecuteUpdateAsync(set => set.SetProperty(j => j.Title, j => j.Title), ct),
            j => j.RowVersion == version, write, ct);

    /// <summary>
    /// FEAT-27: runs <paramref name="write"/> only if the row still has the version the administrator saw. The first statement is a
    /// no-op UPDATE with that condition: it locks the row until the commit, so nothing can change between the check and the write.
    /// </summary>
    private async Task<AdminOutcome> IfUnchangedAsync<T>(string? version, IQueryable<T> row, Func<IQueryable<T>, Task<int>> hold,
        System.Linq.Expressions.Expression<Func<T, bool>> sameVersion, Func<Task<AdminOutcome>> write, CancellationToken ct) where T : class
    {
        if (version is null) return await write();

        // EnableRetryOnFailure means a hand-made transaction has to run inside the execution strategy.
        return await db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            db.ChangeTracker.Clear();
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            if (await hold(row.Where(sameVersion)) == 0) return await row.AnyAsync(ct) ? AdminOutcome.Stale : AdminOutcome.NotFound;

            var outcome = await write();
            if (outcome == AdminOutcome.Done) await transaction.CommitAsync(ct);
            return outcome;
        });
    }

    private async Task<AdminOutcome> WriteJobAsync(int id, AdminJobUpdate update, CancellationToken ct)
    {
        var entity = await db.Jobs.FirstOrDefaultAsync(j => j.Id == id && j.DeletedAt == null, ct);
        if (entity is null) return AdminOutcome.NotFound;

        if (update.Status is { } status)
        {
            entity.Status = status;
            entity.RejectReason = null;
        }
        if (update.Title is not null) entity.Title = update.Title;
        if (update.Company is not null) entity.Company = update.Company;
        if (update.Location is not null) entity.Location = update.Location;
        if (update.SalaryProvided)
        {
            // The text and the numbers must not disagree: re-read the numbers from the new text (unknown text clears them).
            var salary = SalaryText.Parse(update.Salary);
            entity.Salary = update.Salary;
            entity.SalaryMin = salary.Min;
            entity.SalaryMax = salary.Max;
            entity.SalaryCurrency = salary.Currency;
            entity.SalaryNegotiable = salary.Negotiable;
        }

        await db.SaveChangesAsync(ct);
        return AdminOutcome.Done;
    }

    public Task<AdminOutcome> ApproveJobAsync(int id, CancellationToken ct, string? version = null) =>
        IfJobUnchangedAsync(id, version, () => WriteApprovalAsync(id, ct), ct);

    private async Task<AdminOutcome> WriteApprovalAsync(int id, CancellationToken ct)
    {
        // The WHERE clause makes "not active yet" and the write one atomic statement.
        var changed = await db.Jobs.Where(j => j.Id == id && j.DeletedAt == null && j.Status == JobStatus.Pending)
            .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.Status, JobStatus.Active), ct);
        if (changed > 0) return AdminOutcome.Done;

        var status = await db.Jobs.Where(j => j.Id == id && j.DeletedAt == null).Select(j => (JobStatus?)j.Status).FirstOrDefaultAsync(ct);
        return status switch { null => AdminOutcome.NotFound, JobStatus.Active => AdminOutcome.AlreadyActive, _ => AdminOutcome.WrongState };
    }

    public async Task<AdminOutcome> SetEmployerVerificationAsync(int userId, bool verified, string company, DateTime now, CancellationToken ct)
    {
        var employer = db.Employers.Where(e => e.UserId == userId && db.Users.Any(u => u.Id == userId && u.Role == UserRole.Employer && u.DeletedAt == null));
        var changed = await employer.Where(e => e.Name == company && (e.VerifiedAt == null) == verified)
            .ExecuteUpdateAsync(setters => setters.SetProperty(e => e.VerifiedAt, verified ? now : (DateTime?)null).SetProperty(e => e.UpdatedAt, now), ct);
        if (changed > 0) return AdminOutcome.Done;

        return await employer.AnyAsync(ct) ? AdminOutcome.WrongState : AdminOutcome.NotFound;
    }

    public Task<AdminOutcome> RejectJobAsync(int id, string reason, CancellationToken ct, string? version = null) =>
        IfJobUnchangedAsync(id, version, () => WriteRejectionAsync(id, reason, ct), ct);

    private async Task<AdminOutcome> WriteRejectionAsync(int id, string reason, CancellationToken ct)
    {
        var changed = await db.Jobs.Where(j => j.Id == id && j.DeletedAt == null && j.Status == JobStatus.Pending)
            .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.Status, JobStatus.Rejected).SetProperty(j => j.RejectReason, reason), ct);
        return changed > 0 ? AdminOutcome.Done : await MissingOrWrongState(id, ct);
    }

    public Task<AdminOutcome> ReopenJobAsync(int id, CancellationToken ct, string? version = null) =>
        IfJobUnchangedAsync(id, version, () => WriteReopenAsync(id, ct), ct);

    private async Task<AdminOutcome> WriteReopenAsync(int id, CancellationToken ct)
    {
        var changed = await db.Jobs.Where(j => j.Id == id && j.DeletedAt == null && j.Status == JobStatus.Closed)
            .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.Status, JobStatus.Active), ct);
        changed += await db.Jobs.Where(j => j.Id == id && j.DeletedAt == null && j.Status == JobStatus.Rejected)
            .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.Status, JobStatus.Pending).SetProperty(j => j.RejectReason, (string?)null), ct);
        return changed > 0 ? AdminOutcome.Done : await MissingOrWrongState(id, ct);
    }

    public async Task<(string Email, string Title)?> FindJobOwnerAsync(int id, CancellationToken ct)
    {
        var row = await db.Jobs.Where(j => j.Id == id && j.Employer != null)
            .SelectMany(j => db.Users.Where(u => u.Id == j.Employer!.UserId && u.DeletedAt == null), (j, u) => new { u.Email, j.Title })
            .FirstOrDefaultAsync(ct);
        return row is null ? null : (row.Email, row.Title);
    }

    private async Task<AdminOutcome> MissingOrWrongState(int id, CancellationToken ct) =>
        await db.Jobs.AnyAsync(j => j.Id == id && j.DeletedAt == null, ct) ? AdminOutcome.WrongState : AdminOutcome.NotFound;

    public async Task<AdminOutcome> DeleteJobAsync(int id, CancellationToken ct)
    {
        // Soft delete (patch 004, NEW-31): applications and saved-job rows keep their posting, which is closed and hidden everywhere.
        var now = DateTime.UtcNow;
        var changed = await db.Jobs.Where(j => j.Id == id && j.DeletedAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.DeletedAt, (DateTime?)now).SetProperty(j => j.Status, JobStatus.Closed), ct);
        return changed > 0 ? AdminOutcome.Done : AdminOutcome.NotFound;
    }

    // ---- categories -----------------------------------------------------------------------------------------------
    public async Task<IReadOnlyList<AdminCategory>> ListCategoriesAsync(CancellationToken ct) =>
        await db.Categories.AsNoTracking()
            .OrderBy(c => c.Id)
            .Select(c => new AdminCategory(c.Id, c.Name, c.Icon, c.CreatedAt, c.Jobs.Count(j => j.DeletedAt == null), CategoryVersion(c.Name, c.Icon)))
            .ToListAsync(ct);

    public async Task<PagedResult<AdminCategory>> ListCategoriesPageAsync(int page, int pageSize, string? search, AdminSort? sort, CancellationToken ct)
    {
        var categories = db.Categories.AsNoTracking();
        if (search is not null)
        {
            var pattern = EfHelpers.ContainsPattern(search);
            categories = categories.Where(c => EF.Functions.Like(EF.Functions.Collate(c.Name, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter));
        }

        var desc = sort?.Descending ?? false;
        var ordered = sort?.Key switch
        {
            "name" => desc ? categories.OrderByDescending(c => c.Name) : categories.OrderBy(c => c.Name),
            "jobs" => desc ? categories.OrderByDescending(c => c.Jobs.Count(j => j.DeletedAt == null)) : categories.OrderBy(c => c.Jobs.Count(j => j.DeletedAt == null)),
            _ => desc ? categories.OrderByDescending(c => c.Id) : categories.OrderBy(c => c.Id),
        };

        var total = await categories.CountAsync(ct);
        var items = await ordered.ThenBy(c => c.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(c => new AdminCategory(c.Id, c.Name, c.Icon, c.CreatedAt, c.Jobs.Count(j => j.DeletedAt == null), CategoryVersion(c.Name, c.Icon)))
            .ToListAsync(ct);

        return new PagedResult<AdminCategory>(items, total);
    }

    public async Task<int?> AddCategoryAsync(string name, string icon, CancellationToken ct)
    {
        if (await db.Categories.AnyAsync(c => c.Name == name, ct)) return null;

        var entity = new CategoryEntity { Name = name, Icon = icon };
        db.Categories.Add(entity);

        try
        {
            await db.SaveChangesAsync(ct);
            return entity.Id;
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            return null;
        }
    }

    public Task<AdminOutcome> UpdateCategoryAsync(int id, string name, string icon, CancellationToken ct, string? version = null) =>
        IfUnchangedAsync(version, db.Categories.Where(c => c.Id == id),
            rows => rows.ExecuteUpdateAsync(set => set.SetProperty(c => c.Name, c => c.Name), ct),
            c => true, async () =>
            {
                // no generated column here (patch 023): the row is already locked, so reading and comparing is safe
                if (version is not null && await db.Categories.AsNoTracking().Where(c => c.Id == id).Select(c => new { c.Name, c.Icon }).FirstOrDefaultAsync(ct) is { } now
                    && CategoryVersion(now.Name, now.Icon) != version) return AdminOutcome.Stale;
                return await WriteCategoryAsync(id, name, icon, ct);
            }, ct);

    private static string CategoryVersion(string name, string? icon) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(name + '\u001f' + icon)))[..32];

    private async Task<AdminOutcome> WriteCategoryAsync(int id, string name, string icon, CancellationToken ct)
    {
        var entity = await db.Categories.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (entity is null) return AdminOutcome.NotFound;
        if (await db.Categories.AnyAsync(c => c.Name == name && c.Id != id, ct)) return AdminOutcome.NameTaken;

        // BUG-13: accounts hold the industry by name, so a rename takes them along (jobs hold the id).
        var previous = entity.Name;
        entity.Name = name;
        entity.Icon = icon;

        try
        {
            await db.SaveChangesAsync(ct);
            if (previous != name) await db.Users.Where(u => u.Industry == previous).ExecuteUpdateAsync(set => set.SetProperty(u => u.Industry, name), ct);
            return AdminOutcome.Done;
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            return AdminOutcome.NameTaken;
        }
    }

    public async Task<AdminOutcome> DeleteCategoryAsync(int id, int? replacementId, CancellationToken ct) =>
        await db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);

            // NEW-21: saving a posting takes a shared lock on its category row, so with the row locked here no posting can join between the
            // check and the delete. Both rows are locked, lower id first, so two deletions that name each other cannot deadlock.
            foreach (var key in new[] { id, replacementId ?? id }.Distinct().Order())
                await db.Categories.Where(c => c.Id == key).ExecuteUpdateAsync(set => set.SetProperty(c => c.Name, c => c.Name), ct); // changes nothing, locks the row

            var name = await db.Categories.Where(c => c.Id == id).Select(c => c.Name).FirstOrDefaultAsync(ct);
            if (name is null) return AdminOutcome.NotFound;

            if (replacementId is { } other)
            {
                var replacement = await db.Categories.Where(c => c.Id == other).Select(c => c.Name).FirstOrDefaultAsync(ct);
                if (replacement is null) return AdminOutcome.ReplacementNotFound;

                // Archived postings move too. Accounts hold the industry by name (BUG-13).
                await db.Jobs.Where(j => j.CategoryId == id).ExecuteUpdateAsync(set => set.SetProperty(j => j.CategoryId, (int?)other), ct);
                await db.Users.Where(u => u.Industry == name).ExecuteUpdateAsync(set => set.SetProperty(u => u.Industry, replacement), ct);
            }
            else if (await db.Jobs.AnyAsync(j => j.CategoryId == id && j.DeletedAt == null, ct))
            {
                return AdminOutcome.InUse;
            }

            // Only archived postings can be left here; the foreign key (SET NULL) clears them.
            await db.Categories.Where(c => c.Id == id).ExecuteDeleteAsync(ct);
            await transaction.CommitAsync(ct);
            return AdminOutcome.Done;
        });

    // ---- audit snapshots ------------------------------------------------------------------------------------------
    public async Task<string?> DescribeUserAsync(int id, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().Where(u => u.Id == id).Select(u => new { u.Email, u.FullName }).FirstOrDefaultAsync(ct);
        return user is null ? null : $"{user.FullName} <{user.Email}>";
    }

    public async Task<string?> DescribeJobAsync(int id, CancellationToken ct)
    {
        var job = await db.Jobs.AsNoTracking().Where(j => j.Id == id && j.DeletedAt == null).Select(j => new { j.Title, j.Company }).FirstOrDefaultAsync(ct);
        return job is null ? null : $"{job.Title} — {job.Company}";
    }

    public Task<string?> DescribeCategoryAsync(int id, CancellationToken ct) =>
        db.Categories.AsNoTracking().Where(c => c.Id == id).Select(c => c.Name).FirstOrDefaultAsync(ct);

    // ---- contact inbox --------------------------------------------------------------------------------------------
    public async Task<PagedResult<ContactMessageRow>> ListContactMessagesAsync(string? search, int page, int pageSize, AdminSort? sort, CancellationToken ct, string? status = null)
    {
        var messages = db.ContactMessages.AsNoTracking();
        if (status is not null) messages = messages.Where(m => m.Status == status);

        if (search is not null)
        {
            var pattern = EfHelpers.ContainsPattern(search);
            messages = messages.Where(m =>
                EF.Functions.Like(EF.Functions.Collate(m.Name, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter)
                || EF.Functions.Like(EF.Functions.Collate(m.Email, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter)
                || EF.Functions.Like(EF.Functions.Collate(m.Message, EfHelpers.SearchCollation), pattern, EfHelpers.LikeEscapeCharacter));
        }

        var total = await messages.CountAsync(ct);
        var desc = sort?.Descending ?? true;
        var ordered = sort?.Key switch
        {
            "name" => desc ? messages.OrderByDescending(m => m.Name) : messages.OrderBy(m => m.Name),
            "email" => desc ? messages.OrderByDescending(m => m.Email) : messages.OrderBy(m => m.Email),
            "created" => desc ? messages.OrderByDescending(m => m.CreatedAt) : messages.OrderBy(m => m.CreatedAt),
            _ => messages.OrderByDescending(m => m.Id),
        };
        var items = await ordered.ThenByDescending(m => m.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(m => new ContactMessageRow(m.Id, m.Name, m.Email, m.Message, m.CreatedAt, m.Status, m.ResolvedAt))
            .ToListAsync(ct);

        return new PagedResult<ContactMessageRow>(items, total);
    }

    public async Task<string?> SetContactMessageStatusAsync(int id, string status, DateTime nowUtc, CancellationToken ct)
    {
        DateTime? resolvedAt = status == ContactStatus.Resolved ? nowUtc : null;

        // The update applies only to the status that was read, so two administrators cannot both be recorded as moving it from the same state.
        while (true)
        {
            var previous = await db.ContactMessages.AsNoTracking().Where(m => m.Id == id).Select(m => m.Status).FirstOrDefaultAsync(ct);
            if (previous is null || previous == status) return previous;

            var changed = await db.ContactMessages.Where(m => m.Id == id && m.Status == previous)
                .ExecuteUpdateAsync(set => set.SetProperty(m => m.Status, status).SetProperty(m => m.ResolvedAt, resolvedAt), ct);
            if (changed > 0) return previous;
        }
    }

    public async Task<RatingSummary> GetRatingSummaryAsync(CancellationToken ct)
    {
        // One COUNT per star keeps every query trivial (five indexed-scan counts on a small table).
        var distribution = new int[5];
        for (var stars = 1; stars <= 5; stars++)
        {
            var level = stars;
            distribution[stars - 1] = await db.SiteRatings.CountAsync(r => r.Rating == level, ct);
        }

        var count = distribution.Sum();
        var weighted = 0;
        for (var i = 0; i < 5; i++) weighted += distribution[i] * (i + 1);

        return new RatingSummary(count, count == 0 ? 0 : Math.Round((double)weighted / count, 2), distribution);
    }

    public async Task<RatingPublication> SetRatingPublishedAsync(int id, bool published, CancellationToken ct)
    {
        var rating = await db.SiteRatings.Where(r => r.Id == id).Select(r => new { r.Rating, r.Comment }).FirstOrDefaultAsync(ct);
        if (rating is null) return RatingPublication.NotFound;
        if (published && (rating.Rating < 4 || string.IsNullOrWhiteSpace(rating.Comment))) return RatingPublication.NotEligible;

        await db.SiteRatings.Where(r => r.Id == id).ExecuteUpdateAsync(set => set.SetProperty(r => r.Published, published), ct);
        return RatingPublication.Done;
    }

    public async Task<PagedResult<RatingRow>> ListRatingsAsync(int? rating, int page, int pageSize, AdminSort? sort, CancellationToken ct)
    {
        var ratings = db.SiteRatings.AsNoTracking();
        if (rating is { } stars) ratings = ratings.Where(r => r.Rating == stars);

        var total = await ratings.CountAsync(ct);
        var desc = sort?.Descending ?? true;
        var ordered = sort?.Key switch
        {
            "rating" => desc ? ratings.OrderByDescending(r => r.Rating) : ratings.OrderBy(r => r.Rating),
            "created" => desc ? ratings.OrderByDescending(r => r.CreatedAt) : ratings.OrderBy(r => r.CreatedAt),
            _ => ratings.OrderByDescending(r => r.Id),
        };
        var items = await ordered.ThenByDescending(r => r.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(r => new RatingRow(r.Id, r.Rating, r.Comment, r.CreatedAt, r.Published))
            .ToListAsync(ct);

        return new PagedResult<RatingRow>(items, total);
    }
}
