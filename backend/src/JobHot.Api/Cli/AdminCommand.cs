using JobHot.Application.Admin;
using JobHot.Application.Common;

namespace JobHot.Api.Cli;

/// <summary>
/// Operator commands that run instead of the web server: <c>dotnet JobHot.Api.dll admin create|reset-password|suspend &lt;email&gt;</c> (GO-06, NEW-128).
/// They need the same configuration as the API (connection string, <c>Security:HashKey</c>, …), so run them where the API runs, for example
/// <c>docker compose exec api dotnet JobHot.Api.dll admin suspend old@example.com</c>. See docs/first-admin.md.
/// Exit codes: 0 done, 1 refused (nothing changed), 2 wrong usage, 3 the database could not be reached or written, 4 done but NOT in the audit log.
/// </summary>
public static class AdminCommand
{
    public const string Name = "admin";

    public const string Usage = """
        Usage: JobHot.Api admin create <email> [--name "Full Name"]
               JobHot.Api admin reset-password <email>
               JobHot.Api admin suspend <email>
        """;

    private const int NotAudited = 4;

    public static bool IsRequested(string[] args) => args.Length > 0 && string.Equals(args[0], Name, StringComparison.Ordinal);

    public static async Task<int> RunAsync(IServiceProvider services, string[] args, TextWriter output, TextWriter error, CancellationToken ct)
    {
        var command = args.Length > 1 ? args[1] : string.Empty;
        if (command is not ("create" or "reset-password" or "suspend"))
        {
            await error.WriteLineAsync(Usage);
            return 2;
        }

        if (!TryParse(command, args[2..], out var email, out var name, out var problem))
        {
            await error.WriteLineAsync(problem);
            await error.WriteLineAsync(Usage);
            return 2;
        }

        try
        {
            await using var scope = services.CreateAsyncScope();
            return command switch
            {
                "create" => await CreateAsync(scope.ServiceProvider.GetRequiredService<AdminBootstrapService>(), email, name, output, error, ct),
                "reset-password" => await ResetAsync(scope.ServiceProvider.GetRequiredService<AdminAccountService>(), email, output, error, ct),
                _ => await SuspendAsync(scope.ServiceProvider.GetRequiredService<AdminAccountService>(), email, output, error, ct),
            };
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            await error.WriteLineAsync($"The command failed ({exception.GetType().Name}): {exception.Message}");
            await error.WriteLineAsync("Check ConnectionStrings:JobHot and that the database is reachable from here.");
            return 3;
        }
    }

    private static async Task<int> CreateAsync(AdminBootstrapService service, string email, string name, TextWriter output, TextWriter error, CancellationToken ct)
    {
        var result = await service.CreateAdminAsync(email, name, ct);
        if (!result.IsSuccess) return await RefusedAsync(error, result.Error);

        await output.WriteLineAsync($"Administrator created: id {result.Value.Id}, e-mail {result.Value.Email}");
        await PasswordAsync(output, result.Value.Password);
        return await AuditedAsync(error, result.Value.Audited);
    }

    private static async Task<int> ResetAsync(AdminAccountService service, string email, TextWriter output, TextWriter error, CancellationToken ct)
    {
        var result = await service.ResetPasswordAsync(email, ct);
        if (!result.IsSuccess) return await RefusedAsync(error, result.Error);

        await output.WriteLineAsync($"Password replaced for administrator id {result.Value.Id}, e-mail {result.Value.Email}. Earlier sessions have ended and two-step sign-in is removed.");
        await PasswordAsync(output, result.Value.Password);
        if (result.Value.Reactivated) await output.WriteLineAsync("The account was suspended and is active again.");
        return await AuditedAsync(error, result.Value.Audited);
    }

    private static async Task<int> SuspendAsync(AdminAccountService service, string email, TextWriter output, TextWriter error, CancellationToken ct)
    {
        var result = await service.SuspendAsync(email, ct);
        if (!result.IsSuccess) return await RefusedAsync(error, result.Error);

        await output.WriteLineAsync($"Administrator suspended: id {result.Value.Id}, e-mail {result.Value.Email}. Its sessions have ended.");
        return await AuditedAsync(error, result.Value.Audited);
    }

    private static async Task PasswordAsync(TextWriter output, string password)
    {
        await output.WriteLineAsync($"Password (shown once, stored nowhere else): {password}");
        await output.WriteLineAsync("Sign in with it, then change it under \"Cài đặt tài khoản\" to one only you know.");
    }

    private static async Task<int> RefusedAsync(TextWriter error, Error refusal)
    {
        await error.WriteLineAsync($"Nothing changed: {refusal.Message} ({refusal.Code})");
        return 1;
    }

    private static async Task<int> AuditedAsync(TextWriter error, bool audited)
    {
        if (audited) return 0;
        await error.WriteLineAsync("WARNING: the change was made, but the audit log entry could NOT be written. Record it by hand.");
        return NotAudited;
    }

    /// <summary>
    /// The address is positional or <c>--email value</c> / <c>--email=value</c>, given once; <c>--name</c> belongs to <c>create</c>. There is deliberately
    /// no way to pass a password: it would end up in the shell history.
    /// </summary>
    public static bool TryParse(string command, string[] args, out string email, out string name, out string problem)
    {
        email = string.Empty;
        name = string.Empty;
        problem = string.Empty;

        for (var i = 0; i < args.Length; i++)
        {
            var key = args[i];
            string value;
            var equals = key.IndexOf('=', StringComparison.Ordinal);
            if (!key.StartsWith('-'))
            {
                value = key;
                key = "--email";
            }
            else if (equals > 0)
            {
                value = key[(equals + 1)..];
                key = key[..equals];
            }
            else if (i + 1 < args.Length)
            {
                value = args[++i];
            }
            else
            {
                problem = $"{key} needs a value.";
                return false;
            }

            if (key == "--email" && email.Length == 0) email = value;
            else if (key == "--name" && command == "create") name = value;
            else
            {
                problem = key == "--email" ? "Give one e-mail address." : $"Unknown argument '{key}'.";
                return false;
            }
        }

        if (email.Length == 0)
        {
            problem = "An e-mail address is required.";
            return false;
        }

        return true;
    }
}
