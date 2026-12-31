using JobHot.Api.Cli;

namespace JobHot.Api.Tests;

public sealed class AdminCommandTests
{
    [Theory]
    [InlineData("create", new[] { "--email", "a@example.com", "--name", "An" }, "a@example.com", "An")]
    [InlineData("create", new[] { "a@example.com" }, "a@example.com", "")]
    [InlineData("reset-password", new[] { "a@example.com" }, "a@example.com", "")]
    [InlineData("suspend", new[] { "--email=a@example.com" }, "a@example.com", "")]
    public void The_address_may_be_positional_or_named(string command, string[] args, string email, string name)
    {
        Assert.True(AdminCommand.TryParse(command, args, out var gotEmail, out var gotName, out var problem), problem);
        Assert.Equal((email, name), (gotEmail, gotName));
    }

    [Theory]
    [InlineData("suspend", new string[0])]
    [InlineData("suspend", new[] { "a@example.com", "b@example.com" })]
    [InlineData("suspend", new[] { "a@example.com", "--name", "An" })]
    [InlineData("reset-password", new[] { "--password", "chosen-by-hand" })]
    [InlineData("create", new[] { "--email" })]
    public void Anything_else_is_a_usage_error(string command, string[] args) =>
        Assert.False(AdminCommand.TryParse(command, args, out _, out _, out _));
}
