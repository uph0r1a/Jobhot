using JobHot.Application.Auth;
using Microsoft.AspNetCore.DataProtection;

namespace JobHot.Api.Infrastructure;

/// <summary>Encrypts TOTP secrets with the API's data-protection keys (the same key ring as the sessions: back it up).</summary>
public sealed class TwoFactorSecrets(IDataProtectionProvider provider) : ISecretProtector
{
    private readonly IDataProtector _protector = provider.CreateProtector("JobHot.TwoFactor.v1");

    public string Protect(byte[] secret) => Convert.ToBase64String(_protector.Protect(secret));

    public byte[] Unprotect(string protectedSecret) => _protector.Unprotect(Convert.FromBase64String(protectedSecret));
}
