using JobHot.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace JobHot.Infrastructure.Email;

/// <summary>
/// FEAT-24: which language to write to an address in. The recipient's stored choice wins. Without one, the language of the request
/// counts only when the request is the recipient's own (anonymous: sign-up, password reset) or the address has no account yet, so
/// an employer's screen language never decides what a candidate reads. The app sends exactly <c>en</c> or <c>vi</c>; a browser's
/// own <c>en-US,en;q=0.9</c> does not match.
/// </summary>
public sealed class RecipientLanguage(IServiceScopeFactory scopes, IHttpContextAccessor http)
{
    public async Task<bool> IsEnglishAsync(string email, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var account = await scope.ServiceProvider.GetRequiredService<JobHotDbContext>().Users.AsNoTracking()
            .Where(u => u.Email == email && u.DeletedAt == null)
            .Select(u => new { u.Language })
            .FirstOrDefaultAsync(ct);
        if (account?.Language is { } chosen) return chosen == "en";

        var request = http.HttpContext;
        var ownRequest = request is not null && (account is null || request.User.Identity?.IsAuthenticated != true);
        return ownRequest && request!.Request.Headers.AcceptLanguage.ToString() == "en";
    }
}
