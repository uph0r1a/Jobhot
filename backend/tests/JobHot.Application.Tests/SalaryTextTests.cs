using JobHot.Application.Jobs;

namespace JobHot.Application.Tests;

/// <summary>
/// MIG-03: the C# reader of the free-text salary must agree with the SQL backfill in <c>backend/db/004_schema_redesign.sql</c>.
/// The table is the same one <c>backend/tests/schema_check.py</c> runs against MariaDB; change both together.
/// </summary>
public sealed class SalaryTextTests
{
    [Theory]
    [InlineData("Thoả thuận", null, null, "VND", true)]
    [InlineData("Thỏa thuận", null, null, "VND", true)]
    [InlineData("thoa thuan", null, null, "VND", true)]
    [InlineData("Thương lượng", null, null, "VND", true)]
    [InlineData("Negotiable", null, null, "VND", true)]
    [InlineData("10-15 triệu", 10_000_000L, 15_000_000L, "VND", false)]
    [InlineData("10 - 15 triệu/tháng", 10_000_000L, 15_000_000L, "VND", false)]
    [InlineData("15.5-20 triệu", 15_500_000L, 20_000_000L, "VND", false)]
    [InlineData("15,5 – 20 tr", 15_500_000L, 20_000_000L, "VND", false)]
    [InlineData("15 triệu - 20 triệu", 15_000_000L, 20_000_000L, "VND", false)]
    [InlineData("10-15 trieu", 10_000_000L, 15_000_000L, "VND", false)]
    [InlineData("Từ 20 triệu", 20_000_000L, null, "VND", false)]
    [InlineData("Trên 20 triệu", 20_000_000L, null, "VND", false)]
    [InlineData("Tới 30 triệu", null, 30_000_000L, "VND", false)]
    [InlineData("Up to 30 triệu", null, 30_000_000L, "VND", false)]
    [InlineData("20 triệu", 20_000_000L, 20_000_000L, "VND", false)]
    [InlineData("20 triệu/tháng", 20_000_000L, 20_000_000L, "VND", false)]
    [InlineData("$1000", 1000L, 1000L, "USD", false)]
    [InlineData("$1,000 - $2,000", 1000L, 2000L, "USD", false)]
    [InlineData("$1000-$2000", 1000L, 2000L, "USD", false)]
    [InlineData("1000-2000 USD", 1000L, 2000L, "USD", false)]
    [InlineData("1000 USD", 1000L, 1000L, "USD", false)]
    [InlineData("Từ $1,000", 1000L, null, "USD", false)]
    [InlineData("Tới $2,000", null, 2000L, "USD", false)]
    [InlineData("from 1000 USD", 1000L, null, "USD", false)]
    [InlineData("20 triệu - 30 triệu và thưởng", 20_000_000L, 30_000_000L, "VND", false)]
    public void Understood_shapes_are_read_as_numbers(string text, long? min, long? max, string currency, bool negotiable)
    {
        Assert.Equal(new SalaryInfo(min, max, currency, negotiable), SalaryText.Parse(text));
    }

    [Theory]
    [InlineData("Cạnh tranh")]
    [InlineData("15-20")]
    [InlineData("Từ 10 đến 15 triệu")]
    [InlineData("20 triệu + thưởng")]
    [InlineData("")]
    [InlineData("   ")]
    public void Anything_else_is_left_unknown_never_guessed(string text)
    {
        Assert.Equal(SalaryInfo.Unknown, SalaryText.Parse(text));
    }

    [Fact]
    public void A_missing_text_is_unknown()
    {
        Assert.Equal(SalaryInfo.Unknown, SalaryText.Parse(null));
    }

    [Theory]
    [InlineData(15_000_000L, 20_000_000L, "VND", "15-20 triệu")]
    [InlineData(15_500_000L, 20_000_000L, "VND", "15.5-20 triệu")]
    [InlineData(20_000_000L, 20_000_000L, "VND", "20 triệu")]
    [InlineData(20_000_000L, null, "VND", "Từ 20 triệu")]
    [InlineData(null, 30_000_000L, "VND", "Tới 30 triệu")]
    [InlineData(1000L, 2000L, "USD", "$1,000 - $2,000")]
    [InlineData(1000L, 1000L, "USD", "$1,000")]
    [InlineData(1000L, null, "USD", "Từ $1,000")]
    public void The_display_text_is_generated_from_the_numbers_and_reads_back_to_the_same_numbers(long? min, long? max, string currency, string expectedText)
    {
        var info = new SalaryInfo(min, max, currency, false);

        var text = SalaryText.Format(info);

        Assert.Equal(expectedText, text);
        Assert.Equal(info, SalaryText.Parse(text));
    }

    [Fact]
    public void Negotiable_and_empty_have_their_own_text()
    {
        Assert.Equal("Thoả thuận", SalaryText.Format(new SalaryInfo(null, null, "VND", true)));
        Assert.Null(SalaryText.Format(SalaryInfo.Unknown));
    }
}
