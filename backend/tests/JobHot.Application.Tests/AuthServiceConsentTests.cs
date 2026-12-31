using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Application.Files;
using JobHot.Domain;

namespace JobHot.Application.Tests;

/// <summary>SEC-20: an account is created only with explicit acceptance, and the accepted version and time are kept as proof.</summary>
public sealed class AuthServiceConsentTests
{
    private readonly FakeUsers _users = new();
    private readonly AuthService _service;

    public AuthServiceConsentTests()
    {
        var passwords = new FakePasswords();
        _service = new AuthService(_users, passwords, new PasswordTimingDecoy(passwords), new FakeEmail(), new FileStore(new MemoryStorage()));
    }

    private static RegisterRequest Request(bool accept) => new("An Nguyễn", "an@example.com", "Matkhau#1", "job_seeker", null, null, null, accept);

    [Fact]
    public async Task Registration_without_acceptance_is_refused_and_creates_nothing()
    {
        var result = await _service.RegisterAsync(Request(false), CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal("auth.consent_required", result.Error.Code);
        Assert.Empty(_users.Created);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("   ")]
    [InlineData("...")]
    public async Task An_employer_must_name_the_company(string? company)
    {
        var result = await _service.RegisterAsync(new RegisterRequest("An", "an@example.com", "Matkhau#1", "employer", null, company, null, true), CancellationToken.None);

        Assert.Equal("auth.company_required", result.Error.Code);
        Assert.Empty(_users.Created);
    }

    [Fact]
    public async Task The_default_request_does_not_count_as_acceptance()
    {
        var result = await _service.RegisterAsync(new RegisterRequest("An", "an@example.com", "Matkhau#1", null, null, null, null), CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Empty(_users.Created);
    }

    [Fact]
    public async Task Registration_with_acceptance_stores_the_current_version_and_a_time()
    {
        var before = DateTime.UtcNow.AddSeconds(-1);
        var result = await _service.RegisterAsync(Request(true), CancellationToken.None);

        Assert.True(result.IsSuccess);
        var created = Assert.Single(_users.Created);
        Assert.Equal(LegalDocuments.Version, created.ConsentVersion);
        Assert.NotNull(created.ConsentAtUtc);
        Assert.InRange(created.ConsentAtUtc!.Value, before, DateTime.UtcNow.AddSeconds(1));
    }
}
