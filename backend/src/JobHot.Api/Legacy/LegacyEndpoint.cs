using System.Text.Json;
using JobHot.Api.Infrastructure;
using JobHot.Application.Abstractions;
using JobHot.Application.Admin;
using JobHot.Application.Auth;
using JobHot.Application.Categories;
using JobHot.Application.Employer;
using JobHot.Application.Feedback;
using JobHot.Application.Common;
using JobHot.Application.Jobs;
using JobHot.Application.Seeker;
using JobHot.Domain;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Http.Features;

namespace JobHot.Api.Legacy;

/// <summary>
/// Compatibility adapter for the current front end: <c>/index.php?action=…</c> with the PHP envelope and field names.
/// It only calls the same application services as the REST API and is deleted at the end of the migration (TODO §9 step 8).
/// Actions that are not migrated yet answer 501 so a parallel run shows exactly what is missing.
/// </summary>
public static class LegacyEndpoint
{
    private const string NotMigrated = "Chức năng này chưa được chuyển sang API mới.";
    private const long DefaultBodyLimit = 1024 * 1024;
    private const long RegisterBodyLimit = 4 * 1024 * 1024;
    private const long ProfileBodyLimit = 16 * 1024 * 1024;

    // As in PHP, everything that changes data (and login / register) must be a POST with a JSON object body.
    private static readonly HashSet<string> PostActions =
    [
        "login", "register", "save-job", "unsave-job", "apply-job", "update-profile", "update-employer-profile", "contact", "submit-rating",
        "forgot-password", "verify-otp", "reset-password",
        "approve-job", "delete-job", "admin-update-user", "admin-delete-user", "admin-update-job", "admin-delete-job",
        "admin-add-category", "admin-update-category", "admin-delete-category",
    ];

    private static readonly HashSet<string> RetiredActions = ["get-users", "get-employers", "send-confirm-email"];

    public static IEndpointRouteBuilder MapLegacy(this IEndpointRouteBuilder app)
    {
        app.MapMethods(ExceptionHandling.LegacyPath, ["GET", "POST", "OPTIONS"], HandleAsync);
        return app;
    }

    private static async Task<IResult> HandleAsync(
        HttpContext context,
        JobQueryService jobs,
        CategoryQueryService categories,
        AuthService auth,
        AccountAccessService access,
        SeekerService seeker,
        EmployerService employer,
        FeedbackService feedback,
        AdminService admin,
        PasswordResetService passwordReset,
        AccessTokenIssuer tokens,
        CancellationToken ct)
    {
        if (HttpMethods.IsOptions(context.Request.Method)) return Results.Ok();

        var query = context.Request.Query;
        string Q(string name) => query[name].ToString();

        var action = Q("action");
        // Dropped on purpose (BUG-31, SEC-07): never served, never sends mail. Not "not migrated" (501): they do not exist any more.
        if (RetiredActions.Contains(action)) return new LegacyResult(StatusCodes.Status404NotFound, false, "Không tìm thấy.");
        LimitBody(context, action);

        LegacyBody body = default;
        if (PostActions.Contains(action))
        {
            if (!HttpMethods.IsPost(context.Request.Method))
                return new LegacyResult(StatusCodes.Status405MethodNotAllowed, false, "Chỉ hỗ trợ phương thức POST.");

            var parsed = await ReadBodyAsync(context.Request, ct);
            if (parsed is null) return new LegacyResult(StatusCodes.Status400BadRequest, false, "Body JSON không hợp lệ.");
            body = parsed.Value;
        }

        switch (action)
        {
            case "get-jobs":
            {
                var criteria = new JobSearchCriteria(Q("keyword"), Q("workType"), Q("level"), Q("location"), Q("category"));
                var result = await jobs.SearchAsync(criteria, ct);
                return new LegacyResult(200, true, "Lấy danh sách việc làm thành công.", new Dictionary<string, object?>
                {
                    ["jobs"] = result.Items.Select(job => LegacyMapper.Job(job, withCategory: true)).ToList(),
                });
            }

            case "get-job":
            {
                _ = int.TryParse(Q("id"), out var id);
                var result = await jobs.GetAsync(id, ct);
                if (!result.IsSuccess) return Failure(result.Error);

                var row = LegacyMapper.Job(result.Value.Job, withCategory: false);
                row["related_jobs"] = result.Value.Related.Select(LegacyMapper.Related).ToList();
                return new LegacyResult(200, true, "Lấy chi tiết công việc thành công.", row);
            }

            case "get-categories":
            {
                var list = await categories.ListAsync(ct);
                return new LegacyResult(200, true, "Lấy danh sách danh mục thành công.", new Dictionary<string, object?>
                {
                    ["categories"] = list.Select(LegacyMapper.Category).ToList(),
                });
            }

            case "get-stats":
            {
                var stats = await jobs.GetStatsAsync(ct);
                return new LegacyResult(200, true, "Lấy thống kê thành công.", new Dictionary<string, object?>
                {
                    ["jobs"] = stats.Jobs,
                    ["companies"] = stats.Companies,
                    ["candidates"] = stats.Candidates,
                });
            }

            case "login":
            {
                var result = await auth.LoginAsync(body.Text("email"), body.Text("password"), ct);
                if (!result.IsSuccess) return Failure(result.Error);

                var user = result.Value;
                var issued = tokens.Issue(user);
                return new LegacyResult(200, true, "Đăng nhập thành công.", new Dictionary<string, object?>
                {
                    ["token"] = issued.Token,
                    ["role"] = user.Role.ToDb(),
                    ["name"] = user.Name,
                    ["email"] = user.Email,
                    ["industry"] = user.Industry,
                    ["company"] = user.Company,
                    ["avatar"] = user.Avatar,
                });
            }

            case "register":
            {
                var request = new RegisterRequest(body.Text("fullName"), body.Text("email"), body.Text("password"), body.Text("role"), body.Text("industry"), body.Text("company"), body.Text("avatar"), body.Flag("acceptTerms"));
                var result = await auth.RegisterAsync(request, ct);
                if (!result.IsSuccess) return Failure(result.Error);

                return new LegacyResult(200, true, "Đăng ký thành công.", new Dictionary<string, object?> { ["role"] = result.Value.ToDb() });
            }

            // ---- job seeker actions: the account must exist, be active and CURRENTLY be a seeker --------------------------
            case "save-job":
            case "unsave-job":
            case "apply-job":
            case "check-job-status":
            case "get-saved-jobs":
            case "get-applied-jobs":
            case "get-user-profile":
            case "update-profile":
                return await SeekerActionAsync(action, context, body, access, seeker, ct);

            // ---- anonymous forms (no sign-in; limited per IP) -------------------------------------------------------------
            case "contact":
            {
                var result = await feedback.SubmitContactAsync(body.Text("name"), body.Text("email"), body.Text("message"), context.Connection.RemoteIpAddress?.ToString(), ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Phản hồi của bạn đã được gửi thành công.") : Failure(result.Error);
            }

            case "submit-rating":
            {
                var result = await feedback.SubmitRatingAsync(body.Int("rating"), body.Text("comment"), context.Connection.RemoteIpAddress?.ToString(), ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Cảm ơn bạn đã đánh giá!") : Failure(result.Error);
            }

            // ---- employer actions (PHP let any signed-in user call these; now only an active employer can) ------------
            case "get-employer-profile":
            case "update-employer-profile":
                return await EmployerActionAsync(action, context, body, access, employer, ct);

            // ---- password reset (anonymous; the three steps of the Forgot Password page) ---------------------------------
            case "forgot-password":
            {
                var result = await passwordReset.RequestAsync(body.Text("email"), ct);
                return result.IsSuccess ? new LegacyResult(200, true, PasswordResetService.GenericRequestedMessage) : Failure(result.Error);
            }

            case "verify-otp":
            {
                var result = await passwordReset.VerifyAsync(body.Text("email"), body.Text("otp"), ct);
                return result.IsSuccess
                    ? new LegacyResult(200, true, "Xác minh OTP thành công.", new Dictionary<string, object?> { ["verificationToken"] = result.Value })
                    : Failure(result.Error);
            }

            case "reset-password":
            {
                var result = await passwordReset.ResetAsync(body.Text("email"), body.Text("password"), body.Text("verificationToken"), ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Đặt lại mật khẩu thành công.") : Failure(result.Error);
            }

            // ---- administration: PHP read the role from an unsigned token; now an active administrator is required -------
            case "admin-get-stats":
            case "admin-get-users":
            case "admin-get-jobs":
            case "admin-get-categories":
            case "admin-update-user":
            case "admin-delete-user":
            case "admin-update-job":
            case "admin-delete-job":
            case "admin-add-category":
            case "admin-update-category":
            case "admin-delete-category":
            case "approve-job":
            case "delete-job":
                return await AdminActionAsync(action, context, body, access, admin, ct);

            default:
                return new LegacyResult(StatusCodes.Status501NotImplemented, false, NotMigrated);
        }
    }

    private static async Task<IResult> AdminActionAsync(string action, HttpContext context, LegacyBody body, AccountAccessService access, AdminService admin, CancellationToken ct)
    {
        var authentication = await context.AuthenticateAsync(BearerTokenDefaults.AuthenticationScheme);
        if (!authentication.Succeeded || !authentication.Principal.TryGetId(out var userId))
            return new LegacyResult(StatusCodes.Status401Unauthorized, false, "Bạn cần đăng nhập.");

        var allowed = await access.AuthorizeAsync(userId, [UserRole.Admin], authentication.Principal.GetIssuedAt(), ct);
        if (!allowed.IsSuccess) return Failure(allowed.Error);

        switch (action)
        {
            case "admin-get-stats":
                return new LegacyResult(200, true, "OK", LegacyMapper.AdminStats(await admin.GetStatsAsync(ct)));

            case "admin-get-users":
            {
                var users = await admin.ListUsersAsync(null, null, null, null, null, ct);
                return new LegacyResult(200, true, "OK", new Dictionary<string, object?> { ["users"] = users.Items.Select(LegacyMapper.AdminUser).ToList() });
            }

            case "admin-get-jobs":
            {
                var jobs = await admin.ListJobsAsync(null, null, null, null, ct);
                return new LegacyResult(200, true, "OK", new Dictionary<string, object?> { ["jobs"] = jobs.Items.Select(LegacyMapper.AdminJob).ToList() });
            }

            case "admin-get-categories":
                return new LegacyResult(200, true, "OK", new Dictionary<string, object?> { ["categories"] = (await admin.ListCategoriesAsync(ct)).Select(LegacyMapper.AdminCategory).ToList() });

            case "admin-update-user":
            {
                var result = await admin.UpdateUserAsync(userId, body.Int("id"), new UpdateUserCommand(body.Text("full_name"), body.Text("email"), body.Text("role"), body.Text("status")), ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Cập nhật người dùng thành công.") : Failure(result.Error);
            }

            case "admin-delete-user":
            {
                var result = await admin.DeleteUserAsync(userId, body.Int("id"), ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Đã xóa người dùng.") : Failure(result.Error);
            }

            case "admin-update-job":
            {
                var command = new UpdateAdminJobCommand(body.Text("status"), body.Text("title"), body.Text("company"), body.Text("location"), body.Text("salary"));
                var result = await admin.UpdateJobAsync(userId, body.Int("id"), command, ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Cập nhật bài đăng thành công.") : Failure(result.Error);
            }

            case "admin-delete-job":
            {
                var result = await admin.DeleteJobAsync(userId, body.Int("id"), ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Đã xóa bài đăng.") : Failure(result.Error);
            }

            // The two PHP actions the admin screen never called; they take `job_id` instead of `id`.
            case "approve-job":
            {
                var result = await admin.ApproveJobAsync(userId, body.Int("job_id"), ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Đã duyệt tin tuyển dụng.") : Failure(result.Error);
            }

            case "delete-job":
            {
                var result = await admin.DeleteJobAsync(userId, body.Int("job_id"), ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Đã xóa tin tuyển dụng.") : Failure(result.Error);
            }

            case "admin-add-category":
            {
                var result = await admin.AddCategoryAsync(userId, new CategoryCommand(body.Text("name"), body.Text("icon")), ct);
                return result.IsSuccess
                    ? new LegacyResult(200, true, "Thêm danh mục thành công.", new Dictionary<string, object?> { ["id"] = result.Value })
                    : Failure(result.Error);
            }

            case "admin-update-category":
            {
                var result = await admin.UpdateCategoryAsync(userId, body.Int("id"), new CategoryCommand(body.Text("name"), body.Text("icon")), ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Cập nhật danh mục thành công.") : Failure(result.Error);
            }

            default: // admin-delete-category
            {
                var result = await admin.DeleteCategoryAsync(userId, body.Int("id"), ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Đã xóa danh mục.") : Failure(result.Error);
            }
        }
    }

    private static async Task<IResult> EmployerActionAsync(string action, HttpContext context, LegacyBody body, AccountAccessService access, EmployerService employer, CancellationToken ct)
    {
        var authentication = await context.AuthenticateAsync(BearerTokenDefaults.AuthenticationScheme);
        if (!authentication.Succeeded || !authentication.Principal.TryGetId(out var userId))
            return new LegacyResult(StatusCodes.Status401Unauthorized, false, "Bạn cần đăng nhập.");

        var allowed = await access.AuthorizeAsync(userId, [UserRole.Employer], authentication.Principal.GetIssuedAt(), ct);
        if (!allowed.IsSuccess) return Failure(allowed.Error);

        if (action == "get-employer-profile")
        {
            var profile = await employer.GetCompanyAsync(userId, ct);
            return profile.IsSuccess
                ? new LegacyResult(200, true, "Lấy thông tin công ty thành công.", new Dictionary<string, object?>
                {
                    ["full_name"] = profile.Value.FullName,
                    ["email"] = profile.Value.Email,
                    ["company"] = profile.Value.Company,
                    ["industry"] = profile.Value.Industry,
                    ["phone"] = profile.Value.Phone,
                    ["address"] = profile.Value.Address,
                    ["bio"] = profile.Value.Bio,
                    ["website"] = profile.Value.Website,
                    ["company_size"] = profile.Value.CompanySize,
                })
                : Failure(profile.Error);
        }

        var command = new UpdateCompanyCommand(body.Text("company"), body.Text("email"), body.Text("phone"), body.Text("address"), body.Text("website"), body.Text("company_size"), body.Text("industry"), body.Text("bio"));
        var result = await employer.UpdateCompanyAsync(userId, command, ct);
        return result.IsSuccess ? new LegacyResult(200, true, "Cập nhật thông tin công ty thành công.") : Failure(result.Error);
    }

    private static async Task<IResult> SeekerActionAsync(string action, HttpContext context, LegacyBody body, AccountAccessService access, SeekerService seeker, CancellationToken ct)
    {
        var authentication = await context.AuthenticateAsync(BearerTokenDefaults.AuthenticationScheme);
        if (!authentication.Succeeded || !authentication.Principal.TryGetId(out var userId))
            return new LegacyResult(StatusCodes.Status401Unauthorized, false, "Bạn cần đăng nhập.");

        var allowed = await access.AuthorizeAsync(userId, [UserRole.User], authentication.Principal.GetIssuedAt(), ct);
        if (!allowed.IsSuccess) return Failure(allowed.Error);

        _ = int.TryParse(context.Request.Query["job_id"].ToString(), out var queryJobId);
        var bodyJobId = body.Int("job_id");

        switch (action)
        {
            case "save-job":
            {
                var result = await seeker.SaveJobAsync(userId, bodyJobId, ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Đã lưu việc làm.") : Failure(result.Error);
            }

            case "unsave-job":
            {
                var result = await seeker.UnsaveJobAsync(userId, bodyJobId, ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Đã bỏ lưu.") : Failure(result.Error);
            }

            case "apply-job":
            {
                var result = await seeker.ApplyAsync(userId, bodyJobId, ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Ứng tuyển thành công.") : Failure(result.Error);
            }

            case "check-job-status":
            {
                var result = await seeker.GetJobStateAsync(userId, queryJobId, ct);
                return result.IsSuccess
                    ? new LegacyResult(200, true, "OK", new Dictionary<string, object?> { ["applied"] = result.Value.Applied, ["saved"] = result.Value.Saved })
                    : Failure(result.Error);
            }

            case "get-saved-jobs":
                return new LegacyResult(200, true, "OK", new Dictionary<string, object?>
                {
                    ["jobs"] = (await seeker.ListSavedAsync(userId, ct)).Select(LegacyMapper.Saved).ToList(),
                });

            case "get-applied-jobs":
                return new LegacyResult(200, true, "Lấy danh sách ứng tuyển thành công.", (await seeker.ListApplicationsAsync(userId, ct)).Select(LegacyMapper.Applied).ToList());

            case "get-user-profile":
            {
                var result = await seeker.GetProfileAsync(userId, ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Lấy thông tin người dùng thành công.", LegacyMapper.Profile(result.Value)) : Failure(result.Error);
            }

            default: // update-profile
            {
                var command = new UpdateProfileCommand(
                    body.Text("name"), body.Text("email"), body.Text("phone"), body.Text("dob"), body.Text("gender"), body.Text("address"),
                    body.Text("position"), body.Text("experience"), body.Text("skills"), body.Text("industry"), body.Text("bio"),
                    body.Text("avatar"), body.Text("cv"), body.Text("cvName"));
                var result = await seeker.UpdateProfileAsync(userId, command, ct);
                return result.IsSuccess ? new LegacyResult(200, true, "Cập nhật thông tin thành công.", LegacyMapper.ProfileUpdated(result.Value)) : Failure(result.Error);
            }
        }
    }

    /// <summary>Kestrel's global cap is 1 MB; only the endpoints that carry inline images/CVs get more.</summary>
    private static void LimitBody(HttpContext context, string action)
    {
        var limit = action switch
        {
            "update-profile" => ProfileBodyLimit,
            "register" => RegisterBodyLimit,
            _ => DefaultBodyLimit,
        };

        var feature = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (feature is { IsReadOnly: false }) feature.MaxRequestBodySize = limit;
    }

    private static LegacyResult Failure(Error error) => new(ErrorResults.StatusFor(error.Kind), false, error.Message);

    private static async Task<LegacyBody?> ReadBodyAsync(HttpRequest request, CancellationToken ct)
    {
        try
        {
            using var document = await JsonDocument.ParseAsync(request.Body, cancellationToken: ct);
            return document.RootElement.ValueKind == JsonValueKind.Object ? new LegacyBody(document.RootElement.Clone()) : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private readonly record struct LegacyBody(JsonElement? Root)
    {
        public string? Text(string name) =>
            Root is { } root && root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

        /// <summary>True only for the JSON literal <c>true</c>: a consent is never implied by "true" as a string, 1, or a missing field.</summary>
        public bool Flag(string name) =>
            Root is { } root && root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.True;

        /// <summary>PHP's <c>(int)($body[name] ?? 0)</c>: numbers and numeric strings count, anything else is 0.</summary>
        public int Int(string name)
        {
            if (Root is not { } root || !root.TryGetProperty(name, out var value)) return 0;

            return value.ValueKind switch
            {
                JsonValueKind.Number when value.TryGetInt32(out var number) => number,
                JsonValueKind.String when int.TryParse(value.GetString(), out var parsed) => parsed,
                _ => 0,
            };
        }
    }
}
