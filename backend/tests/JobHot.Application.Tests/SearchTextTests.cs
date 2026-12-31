using JobHot.Application.Common;

namespace JobHot.Application.Tests;

/// <summary>FEAT-08: the digest matches like the page does (<c>src/lib/searchText.test.ts</c> holds the same cases).</summary>
public sealed class SearchTextTests
{
    [Theory]
    [InlineData("ke toan ha noi", true)]
    [InlineData("KẾ TOÁN", true)]
    [InlineData("", true)]
    [InlineData(null, true)]
    [InlineData("ke toan hue", false)]
    public void Every_word_must_occur_in_some_field(string? query, bool expected) =>
        Assert.Equal(expected, SearchText.Matches(query, "Kế toán trưởng", null, "Hà Nội"));

    [Fact]
    public void Folds_d_with_stroke_and_decomposed_marks() =>
        Assert.Equal("da nang", SearchText.Fold("Đà Nẵng".Normalize(System.Text.NormalizationForm.FormD)));
}
