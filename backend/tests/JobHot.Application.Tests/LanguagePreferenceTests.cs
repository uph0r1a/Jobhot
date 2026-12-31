using JobHot.Application.Auth;
using JobHot.Application.Push;
using JobHot.Domain;
using Xunit;

namespace JobHot.Application.Tests;

/// <summary>FEAT-24: the stored language and the English status words of server messages.</summary>
public sealed class LanguagePreferenceTests
{
    [Theory]
    [InlineData("en", true)]
    [InlineData("vi", true)]
    [InlineData("fr", false)]
    [InlineData(null, false)]
    public async Task Only_the_two_languages_are_stored(string? language, bool accepted)
    {
        var result = await new LanguagePreferenceService(new FakeUsers()).SetAsync(1, language, CancellationToken.None);

        Assert.Equal(accepted, result.IsSuccess);
    }

    [Theory]
    [InlineData(ApplicationStatus.New)]
    [InlineData(ApplicationStatus.Reviewing)]
    [InlineData(ApplicationStatus.Shortlisted)]
    [InlineData(ApplicationStatus.Interview)]
    [InlineData(ApplicationStatus.Hired)]
    [InlineData(ApplicationStatus.Rejected)]
    public void Every_status_label_has_english(ApplicationStatus status) => Assert.NotEqual("Updated", PushSender.English(PushSender.Label(status)));
}
