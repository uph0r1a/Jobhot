using System.Text;
using JobHot.Application.Admin;
using JobHot.Application.Auth;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Tests;

public sealed class AdminBootstrapServiceTests
{
    private readonly FakeUsers _users = new();
    private readonly FakeAudit _audit = new();
    private readonly AdminBootstrapService _service;

    public AdminBootstrapServiceTests() => _service = new AdminBootstrapService(_users, new FakePasswords(), _audit, TimeProvider.System);

    [Fact]
    public async Task Creates_an_active_administrator_whose_password_is_stored_hashed()
    {
        var result = await _service.CreateAdminAsync("  Owner@Example.com ", "Site Owner", CancellationToken.None);

        Assert.True(result.IsSuccess);
        var user = Assert.Single(_users.Users);
        Assert.Equal(UserRole.Admin, user.Role);
        Assert.Equal(UserStatus.Active, user.Status);
        Assert.Equal("Owner@Example.com", user.Email);
        Assert.Equal("Site Owner", user.FullName);
        Assert.Equal(result.Value.Id, user.Id);
        Assert.Equal("hash:" + result.Value.Password, user.PasswordHash);
        Assert.NotEqual(result.Value.Password, user.PasswordHash);
        var entry = Assert.Single(_audit.Entries);
        Assert.Equal(("admin.create", AdminAccountService.CommandLineActor, "Owner@Example.com"), (entry.Action, entry.AdminId, entry.TargetLabel));
        Assert.True(result.Value.Audited);
    }

    [Fact]
    public async Task A_missing_name_becomes_the_default_name()
    {
        await _service.CreateAdminAsync("owner@example.com", null, CancellationToken.None);

        Assert.Equal(AdminBootstrapService.DefaultName, Assert.Single(_users.Users).FullName);
    }

    [Theory]
    [InlineData(null, "admin.bootstrap_email_required")]
    [InlineData("   ", "admin.bootstrap_email_required")]
    [InlineData("not-an-email", "auth.invalid_email")]
    public async Task A_missing_or_invalid_email_creates_nothing(string? email, string code)
    {
        var result = await _service.CreateAdminAsync(email, "Owner", CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal(ErrorKind.Validation, result.Error.Kind);
        Assert.Equal(code, result.Error.Code);
        Assert.Empty(_users.Users);
    }

    [Fact]
    public async Task A_name_over_100_characters_is_refused()
    {
        var result = await _service.CreateAdminAsync("owner@example.com", new string('a', 101), CancellationToken.None);

        Assert.Equal("auth.name_too_long", result.Error.Code);
        Assert.Empty(_users.Users);
    }

    [Fact]
    public async Task An_existing_account_is_never_touched_or_promoted()
    {
        _users.Users.Add(new User(1, "An", "an@example.com", "hash:old", UserRole.User, UserStatus.Active, null, null, null));

        var result = await _service.CreateAdminAsync("AN@example.com", "An", CancellationToken.None);

        Assert.Equal(ErrorKind.Conflict, result.Error.Kind);
        Assert.Equal("auth.email_taken", result.Error.Code);
        var user = Assert.Single(_users.Users);
        Assert.Equal(UserRole.User, user.Role);
        Assert.Equal("hash:old", user.PasswordHash);
    }

    [Fact]
    public async Task Losing_the_unique_key_race_is_a_conflict_not_a_crash()
    {
        _users.LoseCreateRace = true;

        var result = await _service.CreateAdminAsync("owner@example.com", "Owner", CancellationToken.None);

        Assert.Equal("auth.email_taken", result.Error.Code);
        Assert.Empty(_users.Users);
    }

    [Fact]
    public void Generated_passwords_are_long_unambiguous_random_and_acceptable_to_the_sign_up_rules()
    {
        var seen = new HashSet<string>();
        for (var i = 0; i < 200; i++)
        {
            var password = AdminBootstrapService.GeneratePassword();

            Assert.Equal(AdminBootstrapService.GeneratedPasswordLength, password.Length);
            Assert.True(password.Length >= AuthService.MinPasswordLength);
            Assert.True(Encoding.UTF8.GetByteCount(password) <= AuthService.MaxPasswordBytes);
            Assert.All(password, c => Assert.True(char.IsAsciiLetterOrDigit(c) && "0O1lI".IndexOf(c) < 0, $"unexpected character '{c}'"));
            Assert.True(seen.Add(password), "a generated password repeated");
        }
    }
}
