using Microsoft.EntityFrameworkCore;
using MySqlConnector;

namespace JobHot.Infrastructure.Persistence;

internal static class EfHelpers
{
    private const char LikeEscape = '!';

    /// <summary>Contains-pattern for <c>EF.Functions.Like(…, pattern, "!")</c>; wildcards in the user's text are escaped.</summary>
    public static string ContainsPattern(string value) =>
        "%" + value.Replace("!", "!!", StringComparison.Ordinal).Replace("%", "!%", StringComparison.Ordinal).Replace("_", "!_", StringComparison.Ordinal) + "%";

    public static string LikeEscapeCharacter => LikeEscape.ToString();

    public static bool IsDuplicateKey(DbUpdateException exception) =>
        exception.InnerException is MySqlException { ErrorCode: MySqlErrorCode.DuplicateKeyEntry };
}
