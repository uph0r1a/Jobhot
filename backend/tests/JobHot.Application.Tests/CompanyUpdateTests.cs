using System.Reflection;
using JobHot.Application.Abstractions;
using JobHot.Application.Employer;
using JobHot.Domain;
using Xunit;

namespace JobHot.Application.Tests;

/// <summary>NEW-13: what the company form hands to the repository.</summary>
public sealed class CompanyUpdateTests
{
    private readonly List<CompanyUpdate> _written = [];
    private readonly EmployerService _service;

    public CompanyUpdateTests()
    {
        var employers = Fake<IEmployerRepository>((method, args) =>
        {
            if (method == "UpdateCompanyAsync") _written.Add((CompanyUpdate)args![1]!);
            return method switch { "UpdateCompanyAsync" => Task.FromResult(true), "GetCompanyAsync" => Task.FromResult<EmployerCompany?>(null), _ => null };
        });
        var users = Fake<IUserRepository>((method, _) =>
            method == "FindByIdAsync" ? Task.FromResult<User?>(Owner) : null);
        _service = new EmployerService(employers, users, null!, TimeProvider.System);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("   ")]
    [InlineData("OWNER@jobhot.test")]
    public async Task A_blank_or_unchanged_email_is_never_written(string? email)
    {
        await Update(email);

        Assert.Null(Assert.Single(_written).Email);
    }

    [Theory]
    [InlineData("not-an-address", "auth.invalid_email")]
    [InlineData("someone-else@jobhot.test", "profile.email_needs_confirmation")]
    public async Task A_bad_or_different_email_writes_nothing(string email, string code)
    {
        var error = await Update(email);

        Assert.Equal(code, error);
        Assert.Empty(_written);
    }

    [Fact]
    public async Task A_field_left_out_stays_null_and_an_empty_one_stays_empty()
    {
        await _service.UpdateCompanyAsync(5, new UpdateCompanyCommand("A", null, null, "", null, null, null, null), default);

        var update = Assert.Single(_written);
        Assert.Null(update.Phone);
        Assert.Equal(string.Empty, update.Address);
        Assert.Null(update.Website);
    }

    private static readonly User Owner = new(5, "Owner", "owner@jobhot.test", "hash", UserRole.Employer, UserStatus.Active, null, null, null);

    private static T Fake<T>(Func<string, object?[]?, object?> answer) where T : class
    {
        var proxy = DispatchProxy.Create<T, Proxy>();
        ((Proxy)(object)proxy).Answer = answer;
        return proxy;
    }

    public class Proxy : DispatchProxy
    {
        public Func<string, object?[]?, object?> Answer { get; set; } = (_, _) => null;
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) => Answer(targetMethod!.Name, args);
    }

    private async Task<string?> Update(string? email)
    {
        var result = await _service.UpdateCompanyAsync(5, new UpdateCompanyCommand("A", email, null, null, null, null, null, null), default);
        return result.IsSuccess ? null : result.Error.Code;
    }
}
