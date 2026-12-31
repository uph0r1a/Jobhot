using System.Text;
using JobHot.Application.Employer;
using JobHot.Application.Jobs;
using Xunit;

namespace JobHot.Application.Tests;

/// <summary>NEW-127 screening rules and the NEW-126 evidence checks.</summary>
public sealed class JobScreeningTests
{
    private static string Flags(string text, string level = "Nhân viên", long? max = null, string currency = "VND", string workType = "Full-time") =>
        string.Join(',', JobScreening.Check([text], level, workType, null, max, currency));

    [Theory]
    [InlineData("Ứng viên đặt cọc 500.000đ để giữ chỗ.", "fee_request")]
    [InlineData("Ung vien dong phi dao tao truoc khi di lam", "fee_request")]
    [InlineData("Không cần kinh nghiệm nhưng phải đặt cọc đồng phục.", "fee_request")]
    [InlineData("A registration fee is required.", "fee_request")]
    [InlineData("Công ty không thu phí hồ sơ, miễn phí đào tạo.", "")]
    [InlineData("Ứng viên không cần phải đặt cọc.", "")]
    [InlineData("Liên hệ Zalo 0901 234 567 để nhận việc.", "messaging_only")]
    [InlineData("Inbox Telegram @viecnhe để ứng tuyển", "messaging_only")]
    [InlineData("Chi tiết: https://zalo.me/0901234567", "messaging_only")]
    [InlineData("Liên hệ Zalo 0901234567 hoặc gửi CV tới hr@acme.vn.", "")]
    [InlineData("Chăm sóc khách hàng trên Zalo và Messenger.", "")]
    public void Text_rules(string text, string expected) => Assert.Equal(expected, Flags(text));

    [Fact]
    public void Decomposed_vietnamese_is_matched_too() => Assert.Equal("fee_request", Flags("Yêu cầu đặt cọc".Normalize(NormalizationForm.FormD)));

    [Theory]
    [InlineData("Thực tập sinh", 30_000_000, "VND", "Full-time", "salary_outlier")]
    [InlineData("Nhân viên", 30_000_000, "VND", "Full-time", "")]
    [InlineData("Nhân viên", 5_000, "USD", "Full-time", "salary_outlier")]
    [InlineData("Nhân viên", 500_000, "VND", "Full-time", "salary_outlier")]
    [InlineData("Nhân viên", 500_000, "VND", "Part-time", "")]
    [InlineData("Giám đốc", 400_000_000, "VND", "Full-time", "")]
    public void Salary_against_the_level(string level, long max, string currency, string workType, string expected) =>
        Assert.Equal(expected, Flags("Mô tả", level, max, currency, workType));

    [Theory]
    [InlineData("0312345678", true)]
    [InlineData("0312345678-001", true)]
    [InlineData("031234567", false)]
    [InlineData("0312345678\n", false)]
    public void Tax_code_format(string value, bool valid) => Assert.Equal(valid, CompanyChecks.IsTaxCode(value));

    [Theory]
    [InlineData("hr@acme.vn", "https://www.acme.vn/tuyen-dung", true)]
    [InlineData("hr@mail.acme.vn", "https://acme.vn", true)]
    [InlineData("hr@evilacme.vn", "https://acme.vn", false)]
    [InlineData("hr@gmail.com", "https://gmail.com", false)]
    [InlineData("hr@acme.vn", null, false)]
    public void Email_domain_against_the_website(string email, string? website, bool match) => Assert.Equal(match, CompanyChecks.EmailMatchesWebsite(email, website));
}
