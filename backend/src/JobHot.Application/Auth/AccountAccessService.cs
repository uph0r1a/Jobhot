using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Auth;

/// <summary>
/// Authorises a token-authenticated request against the database, not against what the token claims: a suspended
/// account loses access immediately and a role change applies at once (SEC-09, SEC-10). A token issued before the last
/// password change is rejected too, so resetting a password ends every other session (SEC-16).
/// </summary>
public sealed class AccountAccessService(IUserRepository users)
{
    /// <param name="tokenIssuedAt">When the presented token was issued (its <c>iat</c> claim); <c>null</c> for a token that has none.</param>
    public async Task<Result<AccountState>> AuthorizeAsync(int userId, UserRole[] allowedRoles, DateTimeOffset? tokenIssuedAt, CancellationToken ct)
    {
        var state = await users.GetAccountStateAsync(userId, ct);

        if (state is null)
            return new Error(ErrorKind.Unauthorized, "auth.session_invalid", "Phiên đăng nhập không còn hợp lệ.");
        if (state.PasswordChangedAt is { } changedAt && (tokenIssuedAt is null || tokenIssuedAt.Value.UtcDateTime < changedAt))
            return new Error(ErrorKind.Unauthorized, "auth.session_revoked", "Mật khẩu đã được thay đổi. Vui lòng đăng nhập lại.");
        if (state.Status == UserStatus.Suspended)
            return new Error(ErrorKind.Forbidden, "auth.suspended", "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.");
        if (allowedRoles.Length > 0 && !allowedRoles.Contains(state.Role))
            return new Error(ErrorKind.Forbidden, "auth.forbidden", "Bạn không có quyền thực hiện thao tác này.");

        return Result<AccountState>.Success(state);
    }
}
