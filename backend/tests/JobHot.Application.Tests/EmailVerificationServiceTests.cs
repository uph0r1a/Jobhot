using JobHot.Application.Abstractions;
using JobHot.Application.Auth;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class EmailVerificationServiceTests
{
    private sealed class Fake : IEmailVerificationRepository, IVerificationMailer, IHasher
    {
        public VerificationAccount Account = new(5, "A@jobhot.vn", false);
        public readonly List<string> Sent = [];
        public bool Enabled { get; set; } = true;
        public Task SendAsync(string toEmail, string path, CancellationToken ct)
    {
        Sent.Add(Uri.UnescapeDataString(path.Split('#')[1]));
        return Task.CompletedTask;
    }
        public string Hash(string purpose, string value) => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(purpose + value)));
        public Task<VerificationAccount?> FindAsync(int userId, CancellationToken ct) => Task.FromResult(userId == Account.UserId ? Account : null);
        public Task<VerificationAccount?> FindByEmailAsync(string email, CancellationToken ct) => Task.FromResult<VerificationAccount?>(Account);
        public Task RequireAsync(int userId, CancellationToken ct) { Account = Account with { Required = true }; return Task.CompletedTask; }
        public Task MarkVerifiedAsync(int userId, DateTime now, CancellationToken ct) { Account = Account with { Required = false }; return Task.CompletedTask; }
    }

    private static EmailVerificationService Service(Fake fake) => new(fake, fake, fake, new ResendThrottle(), TimeProvider.System);

    [Fact]
    public async Task The_mailed_link_confirms_and_a_tampered_one_does_not()
    {
        var fake = new Fake();
        var service = Service(fake);
        await service.StartAsync("a@jobhot.vn", default);
        Assert.True(await service.IsRequiredAsync(5, default));
        Assert.NotNull(await service.ConfirmAsync(fake.Sent[0] + "0", default));
        Assert.NotNull(await service.ConfirmAsync("6." + fake.Sent[0][2..], default));
        Assert.Null(await service.ConfirmAsync(fake.Sent[0], default));
        Assert.False(await service.IsRequiredAsync(5, default));
    }

    [Fact]
    public async Task A_new_address_kills_the_old_link_and_resend_waits()
    {
        var fake = new Fake();
        var service = Service(fake);
        await service.StartAsync("a@jobhot.vn", default);
        Assert.NotNull(await service.ResendAsync(5, default));
        fake.Account = fake.Account with { Email = "b@jobhot.vn" };
        Assert.NotNull(await service.ConfirmAsync(fake.Sent[0], default));
    }

    [Fact]
    public async Task Without_mail_nobody_is_asked()
    {
        var fake = new Fake { Enabled = false };
        var service = Service(fake);
        await service.StartAsync("a@jobhot.vn", default);
        Assert.Equal(0, fake.Sent.Count);
        Assert.False(await service.IsRequiredAsync(5, default));
    }
}
