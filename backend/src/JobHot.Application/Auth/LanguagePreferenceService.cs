using JobHot.Application.Abstractions;
using JobHot.Application.Common;

namespace JobHot.Application.Auth;

/// <summary>FEAT-24: remembers the language a signed-in person uses, for what the server writes to them later.</summary>
public sealed class LanguagePreferenceService(IUserRepository users)
{
    public async Task<Result<Unit>> SetAsync(int userId, string? language, CancellationToken ct)
    {
        if (language is not ("vi" or "en")) return new Error(ErrorKind.Validation, "account.invalid_language", "Ngôn ngữ không được hỗ trợ.");

        return await users.SetLanguageAsync(userId, language, ct)
            ? Result<Unit>.Success(default)
            : new Error(ErrorKind.NotFound, "account.not_found", "Không tìm thấy tài khoản.");
    }
}
