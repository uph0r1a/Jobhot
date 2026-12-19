using System.Security.Cryptography;
using System.Text;
using JobHot.Application.Abstractions;

namespace JobHot.Infrastructure.Security;

/// <summary>
/// HMAC-SHA256 with a server-side key. A leaked <c>password_resets</c> table is useless without it: a plain hash of a
/// 6-digit code could be reversed in a millisecond (SEC-15).
/// </summary>
public sealed class HmacHasher : IHasher
{
    public const int MinKeyBytes = 32;

    private readonly byte[] _key;

    public HmacHasher(byte[] key)
    {
        if (key.Length < MinKeyBytes) throw new ArgumentException($"The hash key must be at least {MinKeyBytes} bytes.", nameof(key));
        _key = key;
    }

    public string Hash(string purpose, string value) =>
        Convert.ToHexStringLower(HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes(purpose + "\n" + value)));
}
