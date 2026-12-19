using System.Globalization;
using System.Text.RegularExpressions;
using BCrypt.Net;
using JobHot.Application.Abstractions;

namespace JobHot.Infrastructure.Security;

/// <summary>
/// bcrypt keeps new hashes readable by the PHP API while both back ends share one database. Hashes written with a lower cost
/// (PHP's <c>password_hash</c> default is 10) are rewritten at <see cref="WorkFactor"/> on the next successful login (NEW-09).
/// Moving to Argon2id later uses the same seam: <c>Hash</c> writes the new format, <c>Verify</c> reads both, <c>NeedsRehash</c> is true for the old one.
/// </summary>
public sealed class BCryptPasswordService : IPasswordService
{
    public const int WorkFactor = 12;

    // "$2y$10$" + 53 characters: version, cost. Anything not in this shape is not ours to judge (Verify already refuses it).
    private static readonly Regex HashShape = new(@"^\$2[abxy]\$(\d{2})\$", RegexOptions.CultureInvariant);

    public string Hash(string password) => BCrypt.Net.BCrypt.HashPassword(password, WorkFactor);

    public bool NeedsRehash(string hash)
    {
        var match = HashShape.Match(hash);
        return match.Success && int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture) < WorkFactor;
    }

    public bool Verify(string password, string hash)
    {
        try
        {
            return BCrypt.Net.BCrypt.Verify(password, hash);
        }
        catch (SaltParseException)
        {
            return false; // a malformed stored hash is "wrong password", never a 500
        }
    }
}
