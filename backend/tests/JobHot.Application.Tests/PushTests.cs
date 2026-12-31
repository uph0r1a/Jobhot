using System.Buffers.Text;
using System.Security.Cryptography;
using JobHot.Application.Push;

namespace JobHot.Application.Tests;

public sealed class PushTests
{
    [Theory]
    [InlineData("https://fcm.googleapis.com/fcm/send/x", true)]
    [InlineData("https://updates.push.services.mozilla.com/wpush/v2/x", true)]
    [InlineData("https://web.push.apple.com/x", true)]
    [InlineData("https://db5.notify.windows.com/w/?token=x", true)]
    [InlineData("http://fcm.googleapis.com/x", false)]
    [InlineData("https://fcm.googleapis.com.evil.test/x", false)]
    [InlineData("https://fcm.googleapis.com:8443/x", false)]
    [InlineData("https://169.254.169.254/x", false)]
    public void Only_the_browsers_push_services_are_accepted(string endpoint, bool accepted) => Assert.Equal(accepted, PushService.IsPushService(endpoint));

    [Fact]
    public void Message_is_one_aes128gcm_record_with_the_sender_key_in_its_header()
    {
        using var browser = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var q = browser.ExportParameters(false).Q;
        var subscription = new PushSubscription("https://fcm.googleapis.com/x", Base64Url.EncodeToString([4, .. q.X!, .. q.Y!]), Base64Url.EncodeToString(new byte[16]));

        var body = WebPush.Encrypt("hello"u8, subscription);

        // salt 16, record size 4, key length 1, key 65, then text + delimiter + 16 byte tag.
        Assert.Equal(16 + 4 + 1 + 65 + 5 + 1 + 16, body.Length);
        Assert.Equal(65, body[20]);
        Assert.Equal(4, body[21]);
    }
}
