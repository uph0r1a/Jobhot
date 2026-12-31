using System.Text.Json;
using JobHot.Application.Auth;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class PasswordRulesTests
{
    private static JsonElement Cases()
    {
        var folder = new DirectoryInfo(AppContext.BaseDirectory);
        while (folder is not null && !File.Exists(Path.Combine(folder.FullName, "tests", "contract", "password-cases.json"))) folder = folder.Parent;
        return JsonDocument.Parse(File.ReadAllText(Path.Combine(folder!.FullName, "tests", "contract", "password-cases.json"))).RootElement;
    }

    [Fact]
    public void Length_rules_match_the_cases_the_web_app_uses()
    {
        foreach (var item in Cases().GetProperty("length").EnumerateArray())
        {
            var expected = item[1].GetString() switch { "short" => "auth.password_too_short", "long" => "auth.password_too_long", _ => null };
            Assert.Equal(expected, PasswordRules.Check(item[0].GetString()!)?.Code);
        }
    }

    [Fact]
    public void Leaked_passwords_are_refused_whatever_their_case()
    {
        foreach (var item in Cases().GetProperty("breached").EnumerateArray())
            Assert.Equal("auth.password_breached", PasswordRules.Check(item.GetString()!)?.Code);
    }
}
