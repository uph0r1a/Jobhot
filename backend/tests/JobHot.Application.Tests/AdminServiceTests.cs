using JobHot.Application.Abstractions;
using JobHot.Application.Admin;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Tests;

public sealed class AdminServiceTests
{
    private const int Actor = 1;

    private readonly FakeAdmin _repo = new();
    private readonly FakeAudit _audit = new();
    private readonly FakeClock _clock = new(new DateTimeOffset(2026, 12, 3, 4, 0, 0, TimeSpan.Zero));
    private readonly AdminService _service;

    public AdminServiceTests() => _service = new AdminService(_repo, _audit, _clock, new FakeEmail());

    // ---- users --------------------------------------------------------------------------------------------------
    [Fact]
    public async Task Updating_a_user_with_nothing_to_change_is_a_validation_error()
    {
        var result = await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand(null, null, null, null), CancellationToken.None);

        Assert.Equal("admin.no_changes", result.Error.Code);
        Assert.Equal(0, _repo.Calls);
    }

    [Fact]
    public async Task Nobody_can_be_promoted_to_administrator()
    {
        var result = await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand(null, null, "admin", null), CancellationToken.None);

        Assert.Equal(ErrorKind.Forbidden, result.Error.Kind);
        Assert.Equal("admin.role_not_assignable", result.Error.Code);
        Assert.Equal(0, _repo.Calls);
    }

    [Fact]
    public async Task Unknown_roles_statuses_and_bad_emails_never_reach_the_repository()
    {
        var role = await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand(null, null, "superuser", null), CancellationToken.None);
        var status = await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand(null, null, null, "banned"), CancellationToken.None);
        var email = await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand(null, "nope", null, null), CancellationToken.None);
        var blankName = await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand("   ", null, null, null), CancellationToken.None);
        var longName = await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand(new string('a', 101), null, null, null), CancellationToken.None);

        Assert.Equal("admin.invalid_role", role.Error.Code);
        Assert.Equal("admin.invalid_status", status.Error.Code);
        Assert.Equal("auth.invalid_email", email.Error.Code);
        Assert.Equal("auth.name_required", blankName.Error.Code);
        Assert.Equal("auth.name_too_long", longName.Error.Code);
        Assert.Equal(0, _repo.Calls);
    }

    [Fact]
    public async Task A_valid_user_update_passes_cleaned_values_and_leaves_the_rest_alone()
    {
        // "Nguyễn" typed as decomposed characters must reach the database in NFC (NEW-124).
        var decomposed = "Nguye\u0302\u0303n  An ";
        var result = await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand(decomposed, null, " Employer ", "SUSPENDED"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        var update = _repo.LastUserUpdate!;
        Assert.Equal("Nguy\u1EC5n  An", update.FullName);
        Assert.Null(update.Email);
        Assert.Equal(UserRole.Employer, update.Role);
        Assert.Equal(UserStatus.Suspended, update.Status);
    }

    [Fact]
    public async Task User_write_outcomes_map_to_distinct_errors_never_to_silent_success()
    {
        var command = new UpdateUserCommand("An", null, null, null);

        _repo.Outcome = AdminOutcome.NotFound;
        Assert.Equal(ErrorKind.NotFound, (await _service.UpdateUserAsync(Actor, 5, command, CancellationToken.None)).Error.Kind);

        _repo.Outcome = AdminOutcome.ProtectedAccount;
        Assert.Equal("admin.protected_account", (await _service.UpdateUserAsync(Actor, 5, command, CancellationToken.None)).Error.Code);

        _repo.Outcome = AdminOutcome.EmailTaken;
        Assert.Equal(ErrorKind.Conflict, (await _service.UpdateUserAsync(Actor, 5, command, CancellationToken.None)).Error.Kind);

        _repo.Outcome = AdminOutcome.NotFound;
        Assert.Equal(ErrorKind.NotFound, (await _service.DeleteUserAsync(Actor, 5, CancellationToken.None)).Error.Kind);

        _repo.Outcome = AdminOutcome.ProtectedAccount;
        Assert.Equal(ErrorKind.Forbidden, (await _service.DeleteUserAsync(Actor, 5, CancellationToken.None)).Error.Kind);

        _repo.Outcome = AdminOutcome.Done;
        Assert.True((await _service.DeleteUserAsync(Actor, 5, CancellationToken.None)).IsSuccess);
    }

    [Fact]
    public async Task A_missing_id_is_rejected_before_any_write()
    {
        Assert.Equal(ErrorKind.Validation, (await _service.UpdateUserAsync(Actor, 0, new UpdateUserCommand("An", null, null, null), CancellationToken.None)).Error.Kind);
        Assert.Equal(ErrorKind.Validation, (await _service.DeleteUserAsync(Actor, 0, CancellationToken.None)).Error.Kind);
        Assert.Equal(ErrorKind.Validation, (await _service.DeleteJobAsync(Actor, -1, CancellationToken.None)).Error.Kind);
        Assert.Equal(ErrorKind.Validation, (await _service.ApproveJobAsync(Actor, 0, CancellationToken.None)).Error.Kind);
        Assert.Equal(0, _repo.Calls);
    }

    [Fact]
    public async Task Listing_users_normalises_the_filters_and_clamps_the_page_size()
    {
        await _service.ListUsersAsync("  An ", "EMPLOYER", "bogus", 0, 5000, CancellationToken.None);

        var query = _repo.LastUserQuery!;
        Assert.Equal("An", query.Search);
        Assert.Equal(UserRole.Employer, query.Role);
        Assert.Null(query.Status);
        Assert.Equal(1, query.Page);
        Assert.Equal(AdminService.MaxPageSize, query.PageSize);
    }

    [Fact]
    public async Task Admin_accounts_cannot_be_asked_for_in_the_user_list()
    {
        await _service.ListUsersAsync(null, "admin", null, null, null, CancellationToken.None);

        Assert.Null(_repo.LastUserQuery!.Role); // "admin" is not a filter value: the list never contains administrators
        Assert.Null(_repo.LastUserQuery.Page); // no page = the legacy "everything" contract
    }

    // ---- jobs ---------------------------------------------------------------------------------------------------
    [Fact]
    public async Task Job_updates_validate_the_status_and_refuse_blank_required_fields()
    {
        var status = await _service.UpdateJobAsync(Actor, 3, new UpdateAdminJobCommand("published", null, null, null, null), CancellationToken.None);
        var title = await _service.UpdateJobAsync(Actor, 3, new UpdateAdminJobCommand(null, " ", null, null, null), CancellationToken.None);
        var company = await _service.UpdateJobAsync(Actor, 3, new UpdateAdminJobCommand(null, null, new string('c', 201), null, null), CancellationToken.None);
        var nothing = await _service.UpdateJobAsync(Actor, 3, new UpdateAdminJobCommand(null, null, null, null, null), CancellationToken.None);

        Assert.Equal("admin.invalid_status", status.Error.Code);
        Assert.Equal("job.title_required", title.Error.Code);
        Assert.Equal("job.company_too_long", company.Error.Code);
        Assert.Equal("admin.no_changes", nothing.Error.Code);
        Assert.Equal(0, _repo.Calls);
    }

    [Fact]
    public async Task An_empty_salary_clears_it_while_an_absent_salary_leaves_it()
    {
        await _service.UpdateJobAsync(Actor, 3, new UpdateAdminJobCommand(null, null, null, null, ""), CancellationToken.None);
        Assert.True(_repo.LastJobUpdate!.SalaryProvided);
        Assert.Null(_repo.LastJobUpdate.Salary);

        await _service.UpdateJobAsync(Actor, 3, new UpdateAdminJobCommand("closed", null, null, null, null), CancellationToken.None);
        Assert.False(_repo.LastJobUpdate.SalaryProvided);
        Assert.Equal(JobStatus.Closed, _repo.LastJobUpdate.Status);
    }

    [Fact]
    public async Task Approving_a_job_that_is_already_active_is_a_conflict_and_a_missing_job_is_not_found()
    {
        _repo.Outcome = AdminOutcome.AlreadyActive;
        var already = await _service.ApproveJobAsync(Actor, 3, CancellationToken.None);
        _repo.Outcome = AdminOutcome.NotFound;
        var missing = await _service.ApproveJobAsync(Actor, 3, CancellationToken.None);
        _repo.Outcome = AdminOutcome.Done;
        var approved = await _service.ApproveJobAsync(Actor, 3, CancellationToken.None);

        Assert.Equal("job.already_active", already.Error.Code);
        Assert.Equal(ErrorKind.NotFound, missing.Error.Kind);
        Assert.True(approved.IsSuccess);
    }

    [Fact]
    public async Task Deleting_a_missing_job_is_not_found()
    {
        _repo.Outcome = AdminOutcome.NotFound;

        var result = await _service.DeleteJobAsync(Actor, 3, CancellationToken.None);

        Assert.Equal(ErrorKind.NotFound, result.Error.Kind);
    }

    // ---- categories ---------------------------------------------------------------------------------------------
    [Fact]
    public async Task A_category_needs_a_name_and_gets_the_default_icon_when_none_is_given()
    {
        var blank = await _service.AddCategoryAsync(Actor, new CategoryCommand("  ", null), CancellationToken.None);
        var added = await _service.AddCategoryAsync(Actor, new CategoryCommand(" Kế toán ", " "), CancellationToken.None);

        Assert.Equal("category.name_required", blank.Error.Code);
        Assert.True(added.IsSuccess);
        Assert.Equal(7, added.Value);
        Assert.Equal(("Kế toán", AdminService.DefaultCategoryIcon), _repo.LastCategory);
    }

    [Theory]
    [InlineData("code", "code")]
    [InlineData("heart-pulse", "heart-pulse")]
    [InlineData("  folder  ", "folder")]
    [InlineData(null, "folder")]
    [InlineData("", "folder")]
    [InlineData("💻", "code")]
    [InlineData("🏗️", "hard-hat")]
    [InlineData("🏗", "hard-hat")]
    [InlineData("⚖️", "scale")]
    public async Task A_category_icon_is_stored_as_its_key_and_an_old_emoji_is_converted(string? sent, string stored)
    {
        var result = await _service.AddCategoryAsync(Actor, new CategoryCommand("Kế toán", sent), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(("Kế toán", stored), _repo.LastCategory);
    }

    [Theory]
    [InlineData("rocket")]
    [InlineData("CODE")]
    [InlineData("🚀")]
    [InlineData("<script>")]
    public async Task An_unknown_category_icon_is_refused_and_nothing_is_written(string sent)
    {
        var result = await _service.AddCategoryAsync(Actor, new CategoryCommand("Kế toán", sent), CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal("category.icon_unknown", result.Error.Code);
        Assert.Null(_repo.LastCategory);
    }

    [Fact]
    public async Task Category_limits_and_duplicate_names_are_reported()
    {
        var longName = await _service.AddCategoryAsync(Actor, new CategoryCommand(new string('n', 101), null), CancellationToken.None);
        var longIcon = await _service.AddCategoryAsync(Actor, new CategoryCommand("Y tế", new string('i', CategoryIcons.MaxLength + 1)), CancellationToken.None);

        _repo.CreatedCategoryId = null;
        var duplicate = await _service.AddCategoryAsync(Actor, new CategoryCommand("Y tế", "heart-pulse"), CancellationToken.None);

        Assert.Equal("category.name_too_long", longName.Error.Code);
        Assert.Equal("category.icon_too_long", longIcon.Error.Code);
        Assert.Equal("category.name_taken", duplicate.Error.Code);
        Assert.Equal(ErrorKind.Conflict, duplicate.Error.Kind);
    }

    [Fact]
    public async Task A_stale_edit_is_a_conflict_and_writes_no_audit_entry()
    {
        _repo.Outcome = AdminOutcome.Stale;
        var none = CancellationToken.None;

        var errors = new[]
        {
            (await _service.UpdateUserAsync(Actor, 9, new UpdateUserCommand("Lan", null, null, null, "v0"), none)).Error,
            (await _service.UpdateJobAsync(Actor, 9, new UpdateAdminJobCommand("closed", null, null, null, null, "v0"), none)).Error,
            (await _service.ApproveJobAsync(Actor, 9, none, "v0")).Error,
            (await _service.RejectJobAsync(Actor, 9, "Thiếu lương", none, "v0")).Error,
            (await _service.ReopenJobAsync(Actor, 9, none, "v0")).Error,
            (await _service.UpdateCategoryAsync(Actor, 9, new CategoryCommand("Y tế", null, "v0"), none)).Error,
        };

        Assert.All(errors, e => Assert.Equal("admin.stale", e.Code));
        Assert.Empty(_audit.Entries);
    }

    [Fact]
    public async Task Category_update_and_delete_report_missing_and_duplicate()
    {
        _repo.Outcome = AdminOutcome.NotFound;
        Assert.Equal("category.not_found", (await _service.UpdateCategoryAsync(Actor, 9, new CategoryCommand("Y tế", null), CancellationToken.None)).Error.Code);
        Assert.Equal("category.not_found", (await _service.DeleteCategoryAsync(Actor, 9, CancellationToken.None)).Error.Code);

        _repo.Outcome = AdminOutcome.NameTaken;
        Assert.Equal("category.name_taken", (await _service.UpdateCategoryAsync(Actor, 9, new CategoryCommand("Y tế", null), CancellationToken.None)).Error.Code);

        _repo.Outcome = AdminOutcome.Done;
        Assert.True((await _service.UpdateCategoryAsync(Actor, 9, new CategoryCommand("Y tế", "🏥"), CancellationToken.None)).IsSuccess);
        Assert.True((await _service.DeleteCategoryAsync(Actor, 9, CancellationToken.None)).IsSuccess);
    }

    [Fact]
    public async Task Deleting_a_category_in_use_is_a_conflict_until_another_one_takes_its_postings()
    {
        var none = CancellationToken.None;
        _repo.Outcome = AdminOutcome.InUse;
        Assert.Equal("category.in_use", (await _service.DeleteCategoryAsync(Actor, 9, none)).Error.Code);

        _repo.Outcome = AdminOutcome.ReplacementNotFound;
        Assert.Equal("category.replacement_not_found", (await _service.DeleteCategoryAsync(Actor, 9, none, 99)).Error.Code);
        Assert.Equal("category.replacement_invalid", (await _service.DeleteCategoryAsync(Actor, 9, none, 9)).Error.Code);
        Assert.Equal("category.replacement_invalid", (await _service.DeleteCategoryAsync(Actor, 9, none, 0)).Error.Code);
        Assert.Empty(_audit.Entries);

        _repo.Outcome = AdminOutcome.Done;
        _repo.Label = "Y tế";
        Assert.True((await _service.DeleteCategoryAsync(Actor, 9, none, 2)).IsSuccess);
        Assert.Equal(2, _repo.LastReplacement);
        Assert.Equal("replacement=Y tế", Assert.Single(_audit.Entries).Details);
    }

    // ---- audit trail ----------------------------------------------------------------------------------------------
    [Fact]
    public async Task A_user_update_is_audited_with_the_actor_a_snapshot_and_the_changed_fields_only()
    {
        _repo.Label = "An <an@example.com>";

        await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand("Tên mới", "moi@example.com", "employer", "suspended"), CancellationToken.None);

        var entry = Assert.Single(_audit.Entries);
        Assert.Equal(Actor, entry.AdminId);
        Assert.Equal("user.update", entry.Action);
        Assert.Equal("user", entry.TargetType);
        Assert.Equal(5, entry.TargetId);
        Assert.Equal("An <an@example.com>", entry.TargetLabel);
        Assert.Equal("fullName, email, role=employer, status=suspended", entry.Details);
        Assert.False(entry.Details!.Contains("moi@example.com", StringComparison.Ordinal)); // values of personal fields are not copied into the log
        Assert.Equal(_clock.GetUtcNow().UtcDateTime, entry.CreatedAt);
    }

    [Fact]
    public async Task A_deletion_is_audited_with_the_label_read_before_the_row_was_gone()
    {
        _repo.Label = "Kế toán — Acme";

        await _service.DeleteJobAsync(Actor, 9, CancellationToken.None);

        var entry = Assert.Single(_audit.Entries);
        Assert.Equal("job.delete", entry.Action);
        Assert.Equal("Kế toán — Acme", entry.TargetLabel);
    }

    [Fact]
    public async Task Approvals_and_category_changes_are_audited()
    {
        await _service.ApproveJobAsync(Actor, 3, CancellationToken.None);
        await _service.AddCategoryAsync(Actor, new CategoryCommand("Y tế", null), CancellationToken.None);
        await _service.UpdateCategoryAsync(Actor, 7, new CategoryCommand("Sức khỏe", null), CancellationToken.None);
        await _service.DeleteCategoryAsync(Actor, 7, CancellationToken.None);
        await _service.DeleteUserAsync(Actor, 5, CancellationToken.None);
        await _service.UpdateJobAsync(Actor, 3, new UpdateAdminJobCommand("closed", "Tiêu đề", null, null, ""), CancellationToken.None);

        Assert.Equal(
            new[] { "job.approve", "category.create", "category.update", "category.delete", "user.delete", "job.update" },
            _audit.Entries.Select(entry => entry.Action).ToArray());
        Assert.Equal("status=closed, title, salary", _audit.Entries[5].Details);
        Assert.Equal(7, _audit.Entries[1].TargetId);
    }

    [Fact]
    public async Task Failed_and_rejected_writes_leave_no_audit_entry()
    {
        _repo.Outcome = AdminOutcome.ProtectedAccount;
        await _service.DeleteUserAsync(Actor, 5, CancellationToken.None);
        await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand("An", null, null, null), CancellationToken.None);

        _repo.Outcome = AdminOutcome.NotFound;
        await _service.DeleteJobAsync(Actor, 5, CancellationToken.None);
        await _service.ApproveJobAsync(Actor, 5, CancellationToken.None);

        _repo.Outcome = AdminOutcome.AlreadyActive;
        await _service.ApproveJobAsync(Actor, 5, CancellationToken.None);

        await _service.UpdateUserAsync(Actor, 5, new UpdateUserCommand(null, null, "admin", null), CancellationToken.None); // validation failure
        _repo.CreatedCategoryId = null;
        await _service.AddCategoryAsync(Actor, new CategoryCommand("Trùng", null), CancellationToken.None);

        Assert.Empty(_audit.Entries);
    }

    [Fact]
    public async Task Very_long_labels_are_cut_to_the_column_size()
    {
        _repo.Label = new string('x', 400);

        await _service.DeleteUserAsync(Actor, 5, CancellationToken.None);

        Assert.Equal(255, _audit.Entries[0].TargetLabel!.Length);
    }

    [Fact]
    public async Task Reading_the_audit_log_clamps_paging_and_normalises_the_filter()
    {
        await _service.ListAuditAsync("  user.delete ", 0, 9999, CancellationToken.None);

        Assert.Equal("user.delete", _audit.LastQuery!.Action);
        Assert.Equal(1, _audit.LastQuery.Page);
        Assert.Equal(AdminService.MaxPageSize, _audit.LastQuery.PageSize);
    }

    // ---- inbox ------------------------------------------------------------------------------------------------------
    [Fact]
    public async Task Messages_are_listed_with_a_cleaned_search_and_clamped_paging()
    {
        await _service.ListMessagesAsync("  hỗ trợ ", -4, 0, CancellationToken.None);

        Assert.Equal("hỗ trợ", _repo.LastSearch);
        Assert.Equal(1, _repo.LastPage);
        Assert.Equal(1, _repo.LastPageSize);
    }

    [Fact]
    public async Task Ratings_filter_only_on_one_to_five_stars()
    {
        await _service.ListRatingsAsync(4, 2, 10, CancellationToken.None);
        Assert.Equal(4, _repo.LastRating);
        Assert.Equal(2, _repo.LastPage);

        await _service.ListRatingsAsync(0, null, null, CancellationToken.None);
        Assert.Null(_repo.LastRating);

        await _service.ListRatingsAsync(6, null, null, CancellationToken.None);
        Assert.Null(_repo.LastRating);
    }

    [Fact]
    public async Task Triaging_a_message_audits_the_two_statuses_and_nothing_the_sender_wrote()
    {
        var result = await _service.SetMessageStatusAsync(7, 3, ContactStatus.Resolved, CancellationToken.None);

        Assert.True(result.IsSuccess);
        var entry = Assert.Single(_audit.Entries);
        Assert.Equal("message.status", entry.Action);
        Assert.Equal(3, entry.TargetId);
        Assert.Null(entry.TargetLabel);
        Assert.Equal("unhandled → resolved", entry.Details);

        // the same status again changes nothing and is not audited
        Assert.True((await _service.SetMessageStatusAsync(7, 3, ContactStatus.Resolved, CancellationToken.None)).IsSuccess);
        Assert.Single(_audit.Entries);
    }

    [Fact]
    public async Task An_unknown_status_or_message_is_refused_without_an_audit_entry()
    {
        Assert.Equal("message.invalid_status", (await _service.SetMessageStatusAsync(7, 3, "done", CancellationToken.None)).Error.Code);
        _repo.MessageStatus = null;
        Assert.Equal("message.not_found", (await _service.SetMessageStatusAsync(7, 3, ContactStatus.Resolved, CancellationToken.None)).Error.Code);
        Assert.Empty(_audit.Entries);
    }
}
