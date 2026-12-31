using JobHot.Application.Seeker;
using Xunit;

namespace JobHot.Application.Tests;

/// <summary>NEW-121: what the profile form refuses. Every case is refused before a repository is touched.</summary>
public sealed class ProfileValidationTests
{
    private sealed class Clock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(2026, 12, 29, 18, 0, 0, TimeSpan.Zero); // already the 30th in Vietnam
    }

    private static readonly SeekerService Service = new(null!, null!, null!, null!, new Clock());

    [Theory]
    [InlineData("abc", null, "profile.invalid_dob")]
    [InlineData("1899-12-31", null, "profile.invalid_dob")]
    [InlineData("2999-01-01", null, "profile.dob_in_future")]
    [InlineData("2026-12-31", null, "profile.dob_in_future")]
    [InlineData("2011-12-31", null, "profile.too_young")]
    [InlineData(null, "012345678901234567890123456789012345678901234567890", "profile.field_too_long")]
    public async Task RefusesWithItsCode(string? dob, string? phone, string code)
    {
        var command = new UpdateProfileCommand(Name: "An", Email: null, Phone: phone, Dob: dob, Gender: null, Address: null, Position: null, Experience: null, Industry: null, Skills: null, Bio: null);
        var result = await Service.UpdateProfileAsync(1, command, CancellationToken.None);
        Assert.Equal(code, result.Error.Code);
    }
}
