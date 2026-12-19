using JobHot.Application.Admin;

namespace JobHot.Api.Cli;

/// <summary>
/// Operator commands that run instead of the web server: <c>dotnet JobHot.Api.dll admin create --email you@example.com [--name "Full Name"]</c>.
/// It needs the same configuration as the API (connection string, <c>Security:HashKey</c>, …), so run it where the API runs, for example
/// <c>docker compose exec api dotnet JobHot.Api.dll admin create --email …</c>. See docs/first-admin.md (GO-06).
/// Exit codes: 0 created, 1 refused (invalid or already exists), 2 wrong usage, 3 the database could not be reached or written.
/// </summary>
public static class AdminCommand
{
    public const string Name = "admin";

    public const string Usage = "Usage: JobHot.Api admin create --email <address> [--name \"Full Name\"]";

    public static bool IsRequested(string[] args) => args.Length > 0 && string.Equals(args[0], Name, StringComparison.Ordinal);

    public static async Task<int> RunAsync(IServiceProvider services, string[] args, TextWriter output, TextWriter error, CancellationToken ct)
    {
        if (args.Length < 2 || !string.Equals(args[1], "create", StringComparison.Ordinal))
        {
            await error.WriteLineAsync("Only 'admin create' exists so far (reset-password and suspend are NEW-128).");
            await error.WriteLineAsync(Usage);
            return 2;
        }

        if (!TryParse(args[2..], out var email, out var name, out var problem))
        {
            await error.WriteLineAsync(problem);
            await error.WriteLineAsync(Usage);
            return 2;
        }

        try
        {
            await using var scope = services.CreateAsyncScope();
            var service = scope.ServiceProvider.GetRequiredService<AdminBootstrapService>();
            var result = await service.CreateAdminAsync(email, name, ct);
            if (!result.IsSuccess)
            {
                await error.WriteLineAsync($"Not created: {result.Error.Message} ({result.Error.Code})");
                return 1;
            }

            await output.WriteLineAsync($"Administrator created: id {result.Value.Id}, e-mail {result.Value.Email}");
            await output.WriteLineAsync($"Password (shown once, stored nowhere else): {result.Value.Password}");
            await output.WriteLineAsync("Sign in with it, then replace it with one only you know (\"Quên mật khẩu\" sends a reset code).");
            return 0;
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            await error.WriteLineAsync($"Could not create the administrator ({exception.GetType().Name}): {exception.Message}");
            await error.WriteLineAsync("Check ConnectionStrings:JobHot and that the database is reachable from here.");
            return 3;
        }
    }

    /// <summary>Accepts <c>--email value</c>, <c>--email=value</c> and the same for <c>--name</c>; anything else is a usage error.</summary>
    internal static bool TryParse(string[] args, out string email, out string name, out string problem)
    {
        email = string.Empty;
        name = string.Empty;
        problem = string.Empty;

        for (var i = 0; i < args.Length; i++)
        {
            var key = args[i];
            string value;
            var equals = key.IndexOf('=', StringComparison.Ordinal);
            if (key.StartsWith("--", StringComparison.Ordinal) && equals > 0)
            {
                value = key[(equals + 1)..];
                key = key[..equals];
            }
            else if (key is "--email" or "--name")
            {
                if (i + 1 >= args.Length)
                {
                    problem = $"{key} needs a value.";
                    return false;
                }

                value = args[++i];
            }
            else
            {
                problem = $"Unknown argument '{key}'.";
                return false;
            }

            switch (key)
            {
                case "--email":
                    email = value;
                    break;
                case "--name":
                    name = value;
                    break;
                default:
                    problem = $"Unknown argument '{key}'.";
                    return false;
            }
        }

        if (email.Length == 0)
        {
            problem = "--email is required.";
            return false;
        }

        return true;
    }
}
