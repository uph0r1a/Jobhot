using JobHot.Application.Abstractions;
using JobHot.Application.Jobs;
using JobHot.Domain;
using Microsoft.EntityFrameworkCore;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfAdminRepository(JobHotDbContext db) : IAdminRepository
{
    // ---- overview -------------------------------------------------------------------------------------------------
    public async Task<AdminStats> GetStatsAsync(CancellationToken ct)
    {
        var totalJobs = await db.Jobs.CountAsync(j => j.DeletedAt == null, ct);
        var activeJobs = await db.Jobs.CountAsync(j => j.Status == JobStatus.Active && j.DeletedAt == null, ct);
        var pendingJobs = await db.Jobs.CountAsync(j => j.Status == JobStatus.Pending && j.DeletedAt == null, ct);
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

        return new AdminStats(totalJobs, activeJobs, pendingJobs, totalUsers, employers, seekers, categories, applications, perCategory);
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
            users = users.Where(u => EF.Functions.Like(u.FullName, pattern, EfHelpers.LikeEscapeCharacter) || EF.Functions.Like(u.Email, pattern, EfHelpers.LikeEscapeCharacter));
        }

        var ordered = users.OrderByDescending(u => u.CreatedAt).ThenByDescending(u => u.Id);
        var rows = ordered.Select(u => new AdminUserRow(u.Id, u.FullName, u.Email, u.Role, u.Status, u.Employer == null ? null : u.Employer.Name, u.Position, u.CreatedAt));

        if (query.Page is not { } page)
        {
            var all = await rows.ToListAsync(ct);
            return new PagedResult<AdminUserRow>(all, all.Count);
        }

        var total = await users.CountAsync(ct);
        var items = await rows.Skip((page - 1) * query.PageSize).Take(query.PageSize).ToListAsync(ct);
        return new PagedResult<AdminUserRow>(items, total);
    }

    public async Task<AdminOutcome> UpdateUserAsync(int id, AdminUserUpdate update, CancellationToken ct)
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

            // Soft delete (patch 004): the row stays, so the account's applications, saved jobs and audit references keep their meaning and the
            // e-mail address stays reserved. `suspended` as well, so a token that is still valid is refused at once.
            // The employer's live postings are closed first, in the same transaction, so none is left open without an active owner (NEW-16).
            await db.Jobs.Where(j => j.DeletedAt == null && j.Status != JobStatus.Closed && db.Employers.Any(e => e.Id == j.CompanyId && e.UserId == id))
                .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.Status, JobStatus.Closed), ct);

            var now = DateTime.UtcNow;
            var deleted = await db.Users.Where(u => u.Id == id && u.Role != UserRole.Admin && u.DeletedAt == null)
                .ExecuteUpdateAsync(setters => setters.SetProperty(u => u.DeletedAt, (DateTime?)now).SetProperty(u => u.Status, UserStatus.Suspended), ct);
            await transaction.CommitAsync(ct);

            return deleted > 0 ? AdminOutcome.Done : AdminOutcome.NotFound;
        });
    }

    // ---- jobs -----------------------------------------------------------------------------------------------------
    public async Task<PagedResult<AdminJobRow>> ListJobsAsync(AdminJobQuery query, CancellationToken ct)
    {
        var jobs = db.Jobs.AsNoTracking().Where(j => j.DeletedAt == null);

        if (query.Status is { } status) jobs = jobs.Where(j => j.Status == status);

        if (query.Search is { } search)
        {
            var pattern = EfHelpers.ContainsPattern(search);
            jobs = jobs.Where(j => EF.Functions.Like(j.Title, pattern, EfHelpers.LikeEscapeCharacter) || EF.Functions.Like(j.Company, pattern, EfHelpers.LikeEscapeCharacter));
        }

        var ordered = jobs.OrderByDescending(j => j.CreatedAt).ThenByDescending(j => j.Id);
        var rows = ordered.Select(j => new AdminJobRow(
            j.Id, j.Title, j.Company, j.Location, j.WorkType, j.Level, j.Salary, j.Status, j.CreatedAt, j.Deadline,
            db.Applications.Count(a => a.JobId == j.Id),
            j.CategoryId,
            j.Category == null ? null : j.Category.Name,
            j.Category == null ? null : j.Category.Icon));

        if (query.Page is not { } page)
        {
            var all = await rows.ToListAsync(ct);
            return new PagedResult<AdminJobRow>(all, all.Count);
        }

        var total = await jobs.CountAsync(ct);
        var items = await rows.Skip((page - 1) * query.PageSize).Take(query.PageSize).ToListAsync(ct);
        return new PagedResult<AdminJobRow>(items, total);
    }

    public async Task<AdminOutcome> UpdateJobAsync(int id, AdminJobUpdate update, CancellationToken ct)
    {
        var entity = await db.Jobs.FirstOrDefaultAsync(j => j.Id == id && j.DeletedAt == null, ct);
        if (entity is null) return AdminOutcome.NotFound;

        if (update.Status is { } status) entity.Status = status;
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

    public async Task<AdminOutcome> ApproveJobAsync(int id, CancellationToken ct)
    {
        // The WHERE clause makes "not active yet" and the write one atomic statement.
        var changed = await db.Jobs.Where(j => j.Id == id && j.DeletedAt == null && j.Status != JobStatus.Active)
            .ExecuteUpdateAsync(setters => setters.SetProperty(j => j.Status, JobStatus.Active), ct);
        if (changed > 0) return AdminOutcome.Done;

        return await db.Jobs.AnyAsync(j => j.Id == id && j.DeletedAt == null, ct) ? AdminOutcome.AlreadyActive : AdminOutcome.NotFound;
    }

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
            .Select(c => new AdminCategory(c.Id, c.Name, c.Icon, c.CreatedAt, c.Jobs.Count(j => j.DeletedAt == null)))
            .ToListAsync(ct);

    public async Task<PagedResult<AdminCategory>> ListCategoriesPageAsync(int page, int pageSize, CancellationToken ct)
    {
        var total = await db.Categories.CountAsync(ct);
        var items = await db.Categories.AsNoTracking()
            .OrderBy(c => c.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(c => new AdminCategory(c.Id, c.Name, c.Icon, c.CreatedAt, c.Jobs.Count(j => j.DeletedAt == null)))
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

    public async Task<AdminOutcome> UpdateCategoryAsync(int id, string name, string icon, CancellationToken ct)
    {
        var entity = await db.Categories.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (entity is null) return AdminOutcome.NotFound;
        if (await db.Categories.AnyAsync(c => c.Name == name && c.Id != id, ct)) return AdminOutcome.NameTaken;

        entity.Name = name;
        entity.Icon = icon;

        try
        {
            await db.SaveChangesAsync(ct);
            return AdminOutcome.Done;
        }
        catch (DbUpdateException exception) when (EfHelpers.IsDuplicateKey(exception))
        {
            return AdminOutcome.NameTaken;
        }
    }

    public async Task<AdminOutcome> DeleteCategoryAsync(int id, CancellationToken ct) =>
        // jobs.category_id is ON DELETE SET NULL, so the jobs keep existing, just without a category.
        await db.Categories.Where(c => c.Id == id).ExecuteDeleteAsync(ct) > 0 ? AdminOutcome.Done : AdminOutcome.NotFound;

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

    // ---- inbox (read-only) ----------------------------------------------------------------------------------------
    public async Task<PagedResult<ContactMessageRow>> ListContactMessagesAsync(string? search, int page, int pageSize, CancellationToken ct)
    {
        var messages = db.ContactMessages.AsNoTracking();

        if (search is not null)
        {
            var pattern = EfHelpers.ContainsPattern(search);
            messages = messages.Where(m =>
                EF.Functions.Like(m.Name, pattern, EfHelpers.LikeEscapeCharacter)
                || EF.Functions.Like(m.Email, pattern, EfHelpers.LikeEscapeCharacter)
                || EF.Functions.Like(m.Message, pattern, EfHelpers.LikeEscapeCharacter));
        }

        var total = await messages.CountAsync(ct);
        var items = await messages
            .OrderByDescending(m => m.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(m => new ContactMessageRow(m.Id, m.Name, m.Email, m.Message, m.CreatedAt))
            .ToListAsync(ct);

        return new PagedResult<ContactMessageRow>(items, total);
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

    public async Task<PagedResult<RatingRow>> ListRatingsAsync(int? rating, int page, int pageSize, CancellationToken ct)
    {
        var ratings = db.SiteRatings.AsNoTracking();
        if (rating is { } stars) ratings = ratings.Where(r => r.Rating == stars);

        var total = await ratings.CountAsync(ct);
        var items = await ratings
            .OrderByDescending(r => r.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(r => new RatingRow(r.Id, r.Rating, r.Comment, r.CreatedAt))
            .ToListAsync(ct);

        return new PagedResult<RatingRow>(items, total);
    }
}
