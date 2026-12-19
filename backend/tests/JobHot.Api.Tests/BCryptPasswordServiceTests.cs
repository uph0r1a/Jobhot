using JobHot.Infrastructure.Security;

namespace JobHot.Api.Tests;

/// <summary>NEW-09 with the real bcrypt library: which hashes get rewritten, and that the rewrite verifies.</summary>
public sealed class BCryptPasswordServiceTests
{
    private readonly BCryptPasswordService _service = new();

    // A hash in the shape PHP's password_hash() writes ($2y$, cost 10), made with the library itself so no fixture file is needed:
    // the library prefixes "$2a" or "$2b"; keep everything after those three characters and put the wanted version in front.
    private static string HashAtCost(string password, int cost, string version = "2y") =>
        $"${version}" + BCrypt.Net.BCrypt.HashPassword(password, cost)[3..];

    [Fact]
    public void A_hash_written_today_does_not_need_a_rewrite()
    {
        Assert.False(_service.NeedsRehash(_service.Hash("Matkhau#1")));
    }

    [Theory]
    [InlineData(10, "2y")]
    [InlineData(10, "2a")]
    [InlineData(11, "2b")]
    public void A_lower_cost_hash_needs_a_rewrite_whatever_the_version(int cost, string version)
    {
        Assert.True(_service.NeedsRehash(HashAtCost("Matkhau#1", cost, version)));
    }

    [Fact]
    public void A_higher_cost_hash_is_not_downgraded()
    {
        Assert.False(_service.NeedsRehash(HashAtCost("Matkhau#1", BCryptPasswordService.WorkFactor + 1)));
    }

    [Theory]
    [InlineData("")]
    [InlineData("not-a-hash")]
    [InlineData("$argon2id$v=19$m=65536,t=3,p=4$abc$def")]
    public void Something_that_is_not_bcrypt_is_left_alone(string stored)
    {
        Assert.False(_service.NeedsRehash(stored));
    }

    [Fact]
    public void The_old_hash_verifies_and_so_does_its_replacement()
    {
        var old = HashAtCost("Matkhau#1", 10, "2y");
        Assert.True(_service.Verify("Matkhau#1", old));

        var upgraded = _service.Hash("Matkhau#1");

        Assert.True(_service.Verify("Matkhau#1", upgraded));
        Assert.False(_service.Verify("sai", upgraded));
        Assert.False(_service.NeedsRehash(upgraded));
    }
}
