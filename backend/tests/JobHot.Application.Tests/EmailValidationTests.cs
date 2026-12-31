using System.Text.Json;
using JobHot.Application.Common;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class EmailValidationTests
{
    [Theory]
    [InlineData("an@example.com", true)]
    [InlineData("zero\u200Bwidth@example.com", false)] // zero-width space
    [InlineData("an\u200D@example.com", false)] // zero-width joiner
    [InlineData("\uFEFFan@example.com", false)] // byte-order mark
    [InlineData("an\t@example.com", false)]
    [InlineData("a n@example.com", false)]
    public void Invisible_and_blank_characters_are_refused(string address, bool valid) => Assert.Equal(valid, Input.IsValidEmail(address));

    /// <summary>The width of the e-mail columns: a server limit, so not in the shared cases.</summary>
    [Fact]
    public void Over_254_characters_is_refused() => Assert.False(Input.IsValidEmail(new string('a', 250) + "@c.vn"));

    /// <summary>NEW-53: the browser's test reads the same file.</summary>
    [Fact]
    public void Follows_the_cases_shared_with_the_browser()
    {
        var folder = new DirectoryInfo(AppContext.BaseDirectory);
        while (folder is not null && !File.Exists(Path.Combine(folder.FullName, "tests", "contract", "email-cases.json"))) folder = folder.Parent;
        using var cases = JsonDocument.Parse(File.ReadAllText(Path.Combine(folder!.FullName, "tests", "contract", "email-cases.json")));

        foreach (var (name, valid) in new[] { ("valid", true), ("invalid", false) })
            foreach (var address in cases.RootElement.GetProperty(name).EnumerateArray().Select(a => a.GetString()!))
                Assert.True(Input.IsValidEmail(address) == valid, $"{address} should be {name}");
    }
}
