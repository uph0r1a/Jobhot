using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace JobHot.Application.Jobs;

/// <summary>A salary as numbers: whole units of <see cref="Currency"/> ("VND" or "USD"). Unknown = no min/max and not negotiable.</summary>
public sealed record SalaryInfo(long? Min, long? Max, string Currency, bool Negotiable)
{
    public static SalaryInfo Unknown { get; } = new(null, null, "VND", false);
}

/// <summary>
/// Reads and writes the free-text salary ("15-20 triệu", "$1,000 - $2,000", "Thoả thuận"). The shapes and the results are the same as the
/// SQL backfill in <c>backend/db/004_schema_redesign.sql</c>; anything not understood is <see cref="SalaryInfo.Unknown"/> — nothing is guessed.
/// </summary>
public static partial class SalaryText
{
    public const string Vnd = "VND";
    public const string Usd = "USD";
    public const long MaxAmount = 100_000_000_000;

    private const long Million = 1_000_000;

    public static SalaryInfo Parse(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return SalaryInfo.Unknown;

        var value = text.Normalize(NormalizationForm.FormC).Trim();
        if (Negotiable().IsMatch(value)) return new SalaryInfo(null, null, Vnd, true);

        var range = VndRange().Match(value);
        if (range.Success) return new SalaryInfo(Millions(range.Groups["a"].Value), Millions(range.Groups["b"].Value), Vnd, false);

        var single = VndSingle().Match(value);
        if (single.Success)
        {
            var amount = Millions(single.Groups["n"].Value);
            var min = single.Groups["max"].Success ? null : (long?)amount; // "up to 30" has no minimum
            var max = single.Groups["min"].Success ? null : (long?)amount; // "from 20" has no maximum
            return new SalaryInfo(min, max, Vnd, false);
        }

        var usdBound = UsdBound().Match(value);
        if (usdBound.Success)
        {
            var amount = long.Parse(usdBound.Groups["n"].Value.Replace(",", "", StringComparison.Ordinal), CultureInfo.InvariantCulture);
            return new SalaryInfo(usdBound.Groups["max"].Success ? null : amount, usdBound.Groups["min"].Success ? null : amount, Usd, false);
        }

        if (!Regex.IsMatch(value, "(triệu|trieu|million)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromSeconds(1))
            && (UsdPrefixed().IsMatch(value) || UsdSuffixed().IsMatch(value)))
        {
            var numbers = UsdNumber().Matches(value).Select(m => long.Parse(m.Value.Replace(",", "", StringComparison.Ordinal), CultureInfo.InvariantCulture)).ToList();
            if (numbers.Count is 1 or 2) return new SalaryInfo(numbers[0], numbers[^1], Usd, false);
        }

        return SalaryInfo.Unknown;
    }

    /// <summary>The display text for numbers: "15-20 triệu", "Từ 20 triệu", "Tới 30 triệu", "20 triệu", "$1,000 - $2,000", "Thoả thuận".</summary>
    public static string? Format(SalaryInfo salary)
    {
        if (salary.Negotiable) return "Thoả thuận";
        if (salary.Min is null && salary.Max is null) return null;

        if (salary.Currency == Usd)
        {
            string Dollars(long amount) => "$" + amount.ToString("N0", CultureInfo.InvariantCulture);
            return (salary.Min, salary.Max) switch
            {
                ({ } lo, { } hi) when lo == hi => Dollars(lo),
                ({ } lo, { } hi) => $"{Dollars(lo)} - {Dollars(hi)}",
                ({ } lo, null) => $"Từ {Dollars(lo)}",
                (null, { } hi) => $"Tới {Dollars(hi)}",
                _ => null,
            };
        }

        static string M(long amount)
        {
            var millions = amount / (decimal)Million;
            return millions == decimal.Truncate(millions) ? ((long)millions).ToString(CultureInfo.InvariantCulture) : millions.ToString("0.##", CultureInfo.InvariantCulture);
        }

        return (salary.Min, salary.Max) switch
        {
            ({ } lo, { } hi) when lo == hi => $"{M(lo)} triệu",
            ({ } lo, { } hi) => $"{M(lo)}-{M(hi)} triệu",
            ({ } lo, null) => $"Từ {M(lo)} triệu",
            (null, { } hi) => $"Tới {M(hi)} triệu",
            _ => null,
        };
    }

    private static long Millions(string number) =>
        (long)Math.Round(decimal.Parse(number.Replace(',', '.'), CultureInfo.InvariantCulture) * Million, MidpointRounding.AwayFromZero);

    private const RegexOptions Options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
    private const int TimeoutMs = 1000;
    private const string N = "[0-9]+(?:[.,][0-9]+)?";
    private const string Unit = "(?:triệu|trieu|tr|million|m)";

    [GeneratedRegex(@"^\s*(?:(?:thoả|thỏa|thoa)\s+(?:thuận|thuan)|(?:thương|thuong)\s+(?:lượng|luong)|negotiable)", Options, TimeoutMs)]
    private static partial Regex Negotiable();

    [GeneratedRegex(@"^\s*(?<a>" + N + @")\s*" + Unit + @"?\s*[-–—]\s*(?<b>" + N + @")\s*" + Unit + @"(?:[\s/]|$)", Options, TimeoutMs)]
    private static partial Regex VndRange();

    [GeneratedRegex(@"^\s*(?:(?<min>từ|tu|trên|tren|from|over)|(?<max>tới|toi|đến|den|up\s+to|tối\s+đa|toi\s+da))?\s*(?<n>" + N + @")\s*" + Unit + @"(?:\s*/[^0-9]*)?\s*$", Options, TimeoutMs)]
    private static partial Regex VndSingle();

    [GeneratedRegex(@"^\s*(?:(?<min>từ|tu|trên|tren|from|over)|(?<max>tới|toi|đến|den|up\s+to|tối\s+đa|toi\s+da))\s*(?:\$\s*(?<n>[0-9][0-9,]*)|(?<n>[0-9][0-9,]*)\s*(?:usd|\$))\s*$", Options, TimeoutMs)]
    private static partial Regex UsdBound();

    [GeneratedRegex(@"^\s*\$\s*[0-9]", Options, TimeoutMs)]
    private static partial Regex UsdPrefixed();

    [GeneratedRegex(@"^\s*[0-9][0-9,]*(?:\s*[-–—]\s*\$?\s*[0-9][0-9,]*)?\s*(?:usd|\$)\s*$", Options, TimeoutMs)]
    private static partial Regex UsdSuffixed();

    [GeneratedRegex(@"[0-9][0-9,]*", Options, TimeoutMs)]
    private static partial Regex UsdNumber();
}
