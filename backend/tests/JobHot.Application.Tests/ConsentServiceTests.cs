using JobHot.Application.Auth;
using JobHot.Application.Common;

namespace JobHot.Application.Tests;

/// <summary>SEC-20.</summary>
public sealed class ConsentServiceTests
{
    private sealed class Consents : IConsentRepository
    {
        public string? Version;
        public Task<string?> AcceptedVersionAsync(int userId, CancellationToken ct) => Task.FromResult(Version);
        public Task AcceptAsync(int userId, string version, DateTime now, CancellationToken ct) { Version = version; return Task.CompletedTask; }
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData("2025-01-01", true)]
    [InlineData(ConsentService.RequiredFrom, false)]
    [InlineData("2099-01-01", false)]
    public async Task Consent_is_asked_only_without_a_record_from_the_consent_box_onwards(string? stored, bool required)
    {
        var service = new ConsentService(new Consents { Version = stored }, TimeProvider.System);

        Assert.Equal(required, await service.IsRequiredAsync(1, default));
    }

    [Fact]
    public async Task Only_the_current_version_can_be_accepted()
    {
        var consents = new Consents();
        var service = new ConsentService(consents, TimeProvider.System);

        Assert.Equal("legal.version_changed", (await service.AcceptAsync(1, "2000-01-01", default))!.Code);
        Assert.Null(consents.Version);
        Assert.Null(await service.AcceptAsync(1, LegalDocuments.Version, default));
        Assert.Equal(LegalDocuments.Version, consents.Version);
    }

    [Theory]
    [InlineData("203.0.113.87", "203.0.113.0")]
    [InlineData("::ffff:203.0.113.87", "203.0.113.0")]
    [InlineData("2001:db8:abcd:12:34:56:78:9a", "2001:db8:abcd::")]
    [InlineData("::1", "::")]
    [InlineData("not an address", null)]
    [InlineData(null, null)]
    public void Only_the_network_part_of_an_address_is_kept(string? full, string? kept) => Assert.Equal(kept, IpMinimiser.Minimise(full));
}
