using System.Buffers.Binary;
using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace JobHot.Application.Push;

/// <summary>Web Push without a library: message encryption (RFC 8291, aes128gcm) and the VAPID signature (RFC 8292).</summary>
public static class WebPush
{
    private const int PointLength = 65;
    private const int RecordSize = 4096;

    public static byte[] Encrypt(ReadOnlySpan<byte> payload, PushSubscription subscription)
    {
        var receiver = Base64Url.DecodeFromChars(subscription.P256dh);
        var auth = Base64Url.DecodeFromChars(subscription.Auth);

        using var receiverKey = ECDiffieHellman.Create(Parameters(receiver));
        using var senderKey = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var sender = Point(senderKey.ExportParameters(false).Q);
        using var receiverPublic = receiverKey.PublicKey;
        var secret = senderKey.DeriveRawSecretAgreement(receiverPublic);

        var salt = RandomNumberGenerator.GetBytes(16);
        var ikm = HKDF.DeriveKey(HashAlgorithmName.SHA256, secret, 32, auth, [.. "WebPush: info\0"u8, .. receiver, .. sender]);
        var key = HKDF.DeriveKey(HashAlgorithmName.SHA256, ikm, 16, salt, "Content-Encoding: aes128gcm\0"u8.ToArray());
        var nonce = HKDF.DeriveKey(HashAlgorithmName.SHA256, ikm, 12, salt, "Content-Encoding: nonce\0"u8.ToArray());

        // One record: the text, then the 0x02 "last record" delimiter.
        byte[] plain = [.. payload, 2];
        var body = new byte[16 + 4 + 1 + PointLength + plain.Length + 16];
        salt.CopyTo(body, 0);
        BinaryPrimitives.WriteUInt32BigEndian(body.AsSpan(16), RecordSize);
        body[20] = PointLength;
        sender.CopyTo(body, 21);
        const int start = 21 + PointLength;
        using var aes = new AesGcm(key, 16);
        aes.Encrypt(nonce, plain, body.AsSpan(start, plain.Length), body.AsSpan(start + plain.Length));
        return body;
    }

    /// <summary>The <c>Authorization</c> header value for one push service.</summary>
    public static string Authorization(string endpoint, PushOptions options, DateTimeOffset now)
    {
        using var key = SigningKey(options);
        var header = Base64Url.EncodeToString("""{"typ":"JWT","alg":"ES256"}"""u8);
        var claims = Base64Url.EncodeToString(JsonSerializer.SerializeToUtf8Bytes(new
        {
            aud = new Uri(endpoint).GetLeftPart(UriPartial.Authority),
            exp = now.AddHours(12).ToUnixTimeSeconds(),
            sub = options.Subject,
        }));
        var signature = key.SignData(Encoding.ASCII.GetBytes($"{header}.{claims}"), HashAlgorithmName.SHA256);
        return $"vapid t={header}.{claims}.{Base64Url.EncodeToString(signature)}, k={options.PublicKey}";
    }

    /// <summary>Throws when the configured keys are not a P-256 pair, so a typo stops the start and not the first notification.</summary>
    public static void Validate(PushOptions options)
    {
        using var key = SigningKey(options);
        using var verify = ECDsa.Create(Parameters(Base64Url.DecodeFromChars(options.PublicKey)));
        byte[] probe = [1];
        if (!verify.VerifyData(probe, key.SignData(probe, HashAlgorithmName.SHA256), HashAlgorithmName.SHA256))
            throw new CryptographicException("Push:PublicKey does not belong to Push:PrivateKey.");
    }

    private static ECDsa SigningKey(PushOptions options)
    {
        var parameters = Parameters(Base64Url.DecodeFromChars(options.PublicKey));
        parameters.D = Base64Url.DecodeFromChars(options.PrivateKey);
        return ECDsa.Create(parameters);
    }

    internal static ECParameters Parameters(byte[] point)
    {
        if (point.Length != PointLength || point[0] != 4) throw new CryptographicException("Not an uncompressed P-256 point.");
        return new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = point[1..33], Y = point[33..] } };
    }

    private static byte[] Point(ECPoint q) => [4, .. q.X!, .. q.Y!];
}
