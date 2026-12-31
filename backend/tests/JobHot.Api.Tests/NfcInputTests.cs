using System.Text;
using System.Text.Json;
using JobHot.Api.Infrastructure;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace JobHot.Api.Tests;

public sealed class NfcInputTests
{
    private const string Nfc = "Trưởng Phòng Đào Tạo";
    private static string Nfd => Nfc.Normalize(NormalizationForm.FormD);

    private static async Task<HttpContext> Send(string json, string query = "")
    {
        var context = new DefaultHttpContext();
        var bytes = Encoding.UTF8.GetBytes(json);
        context.Request.Method = "POST";
        context.Request.ContentType = "application/json; charset=utf-8";
        context.Request.ContentLength = bytes.Length;
        context.Request.Body = new MemoryStream(bytes);
        context.Request.QueryString = new QueryString(query);
        await NfcInput.ApplyAsync(context);
        return context;
    }

    private static async Task<string> Body(HttpContext context) => await new StreamReader(context.Request.Body).ReadToEndAsync();

    [Fact]
    public async Task Json_strings_at_any_depth_become_NFC_but_secrets_do_not()
    {
        var context = await Send(JsonSerializer.Serialize(new { title = Nfd, nested = new { list = new[] { Nfd } }, password = Nfd, currentPassword = Nfd, count = 3 }));
        using var body = JsonDocument.Parse(await Body(context));
        Assert.Equal(Nfc, body.RootElement.GetProperty("title").GetString());
        Assert.Equal(Nfc, body.RootElement.GetProperty("nested").GetProperty("list")[0].GetString());
        Assert.Equal(Nfd, body.RootElement.GetProperty("password").GetString());
        Assert.Equal(Nfd, body.RootElement.GetProperty("currentPassword").GetString());
        Assert.Equal(3, body.RootElement.GetProperty("count").GetInt32());
    }

    [Theory]
    [InlineData("{\"a\":\"already fine\"}")]
    [InlineData("{ not json")]
    [InlineData("{\"a\":\"x\",\"a\":\"y\"}")]
    public async Task A_body_that_needs_no_change_reaches_the_endpoint_byte_for_byte(string json) =>
        Assert.Equal(json, await Body(await Send(json)));

    [Fact]
    public async Task Query_values_become_NFC()
    {
        var context = await Send("{}", "?keyword=" + Uri.EscapeDataString(Nfd) + "&token=" + Uri.EscapeDataString(Nfd));
        Assert.Equal(Nfc, context.Request.Query["keyword"].ToString());
        Assert.Equal(Nfd, context.Request.Query["token"].ToString());
    }

    [Fact]
    public void Form_fields_become_NFC()
    {
        var form = NfcInput.Form(new FormCollection(new() { ["fullName"] = Nfd, ["password"] = Nfd }));
        Assert.Equal(Nfc, form["fullName"].ToString());
        Assert.Equal(Nfd, form["password"].ToString());
    }
}
