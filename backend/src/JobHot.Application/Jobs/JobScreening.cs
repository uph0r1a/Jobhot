using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace JobHot.Application.Jobs;

/// <summary>
/// NEW-127: cheap rules that send a posting to the moderation queue. A flag never rejects anything; a moderator decides.
/// Matching ignores case and Vietnamese accents. The phrases and salary ceilings are first guesses, to tune on real postings.
/// </summary>
public static partial class JobScreening
{
    public const string FeeRequest = "fee_request";
    public const string MessagingOnly = "messaging_only";
    public const string SalaryOutlier = "salary_outlier";

    private const long UsdToVnd = 25_000;
    private const long LowestPlausibleMonthly = 1_000_000;

    /// <summary>Highest plausible monthly pay in VND per level.</summary>
    private static readonly Dictionary<string, long> Ceilings = new(StringComparer.Ordinal)
    {
        ["thuc tap sinh"] = 20_000_000,
        ["nhan vien"] = 80_000_000,
        ["senior"] = 150_000_000,
        ["truong nhom"] = 150_000_000,
        ["manager"] = 250_000_000,
        ["giam doc"] = 600_000_000,
    };

    public static IReadOnlyList<string> Check(IEnumerable<string?> texts, string level, string workType, long? salaryMin, long? salaryMax, string currency)
    {
        var text = Fold(string.Join("\n", texts.Where(t => !string.IsNullOrWhiteSpace(t))));
        var flags = new List<string>();

        if (Fee().Matches(text).Any(m => !Negation().IsMatch(text[..m.Index]))) flags.Add(FeeRequest);
        if (Messaging().IsMatch(text) && !OtherContact().IsMatch(text)) flags.Add(MessagingOnly);
        if (IsSalaryOutlier(Fold(level), Fold(workType), salaryMin, salaryMax, currency)) flags.Add(SalaryOutlier);

        return flags;
    }

    private static bool IsSalaryOutlier(string level, string workType, long? min, long? max, string currency)
    {
        if ((max ?? min) is not { } top || top <= 0) return false;
        var rate = currency == SalaryText.Usd ? UsdToVnd : 1;
        var vnd = top > long.MaxValue / rate ? long.MaxValue : top * rate;
        if (Ceilings.TryGetValue(level, out var ceiling) && vnd > ceiling) return true;

        // Hourly and per-project pay is legitimately small, and so is an internship allowance.
        return workType == "full-time" && level != "thuc tap sinh" && vnd < LowestPlausibleMonthly;
    }

    /// <summary>Lower case, no accents, đ as d, HTML tags removed. Handles NFC and NFD input alike.</summary>
    private static string Fold(string value)
    {
        var builder = new StringBuilder(value.Length);
        foreach (var c in Tags().Replace(value, " ").Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
            var lower = char.ToLowerInvariant(c);
            builder.Append(lower == 'đ' ? 'd' : lower);
        }

        return builder.ToString();
    }

    [GeneratedRegex(@"\b(dat coc|tien coc|tien the chan|nop phi|dong phi|dong tien|nop tien truoc|phi ho so|phi dao tao|phi dong phuc|phi giu cho|phi phong van|registration fee|application fee|upfront fee|security deposit|pay a deposit|deposit required)\b", RegexOptions.CultureInvariant)]
    private static partial Regex Fee();

    /// <summary>"không thu phí…", "miễn phí…", "no … fee": a negation at most two words before the phrase, in the same clause.</summary>
    [GeneratedRegex(@"\b(khong|ko|mien|no)([ \t]+\w+){0,2}[ \t]*$", RegexOptions.CultureInvariant | RegexOptions.RightToLeft)]
    private static partial Regex Negation();

    [GeneratedRegex(@"\b(lien he|nhan tin|inbox|ib|ket ban|add|gui cv|ung tuyen|contact|apply)\b[^.\n]{0,40}\b(zalo|telegram|whatsapp|viber|messenger)\b|\b(zalo|telegram|whatsapp|viber)[ \t]*[:\-]?[ \t]*(\+?[0-9][0-9 .]{7,}|@\w{3,})|\b(t\.me|zalo\.me|wa\.me|m\.me)/", RegexOptions.CultureInvariant)]
    private static partial Regex Messaging();

    /// <summary>An e-mail address or an ordinary web link: the messaging handle is then not the only way in.</summary>
    [GeneratedRegex(@"[\w.+\-]+@[\w\-]+\.[a-z]{2,}|https?://(?!(t\.me|zalo\.me|wa\.me|m\.me)/)", RegexOptions.CultureInvariant)]
    private static partial Regex OtherContact();

    [GeneratedRegex("<[^>]*>", RegexOptions.CultureInvariant)]
    private static partial Regex Tags();
}
