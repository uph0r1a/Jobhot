using System.Reflection;
using JobHot.Infrastructure.Email;
using Xunit;

namespace JobHot.Infrastructure.Tests;

/// <summary>NEW-24: whatever is put into any template, in either language, reaches the HTML as text.</summary>
public sealed class EmailEncodingTests
{
    private const string Hostile = "<x-attack a='1' b=\"2\">";

    [Fact]
    public void No_template_copies_a_value_into_its_html_unencoded()
    {
        var templates = typeof(EmailTemplates).GetMethods(BindingFlags.Public | BindingFlags.Static)
            .Where(m => m.ReturnType == typeof(EmailMessage)).ToArray();
        Assert.True(templates.Length >= 8, "templates not found");

        foreach (var template in templates)
        {
            foreach (var english in new[] { false, true })
            {
                var arguments = template.GetParameters().Select(p =>
                    p.ParameterType == typeof(bool) ? english
                    : p.Name == "siteUrl" ? "https://jobhot.test"
                    : p.ParameterType == typeof(string) ? Hostile
                    : p.HasDefaultValue ? p.DefaultValue
                    : (object?)null).ToArray();

                var mail = (EmailMessage)template.Invoke(null, arguments)!;

                Assert.False(mail.HtmlBody.Contains("<x-attack", StringComparison.Ordinal), template.Name);
                Assert.False(mail.HtmlBody.Contains("jobhot.vn/", StringComparison.Ordinal), template.Name);
            }
        }
    }
}
