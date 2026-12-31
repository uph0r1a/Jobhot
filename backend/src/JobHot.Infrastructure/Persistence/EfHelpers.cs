using Microsoft.EntityFrameworkCore;
using MySqlConnector;

namespace JobHot.Infrastructure.Persistence;

internal static class EfHelpers
{
    /// <summary>
    /// NEW-106: every text search compares with this collation, so "dao tao" finds "Đào tạo". The columns' own collations fold the vowel
    /// marks but not đ. Applied in the query, not to the columns: a column change would break comparisons between columns ("illegal mix of
    /// collations") and could make two unique names equal. MariaDB 10.11 and MySQL know it.
    /// </summary>
    public const string SearchCollation = "utf8mb4_unicode_520_ci";

    private const char LikeEscape = '!';

    /// <summary>Contains-pattern for <c>EF.Functions.Like(…, pattern, "!")</c>; wildcards in the user's text are escaped.</summary>
    public static string ContainsPattern(string value) =>
        "%" + value.Replace("!", "!!", StringComparison.Ordinal).Replace("%", "!%", StringComparison.Ordinal).Replace("_", "!_", StringComparison.Ordinal) + "%";

    public static string LikeEscapeCharacter => LikeEscape.ToString();

    public static bool IsDuplicateKey(DbUpdateException exception) =>
        exception.InnerException is MySqlException { ErrorCode: MySqlErrorCode.DuplicateKeyEntry };
}
