namespace JobHot.Application.Admin;

/// <summary>
/// The icon keys a category may carry (UI-04). The database stores the key (<c>code</c>, <c>megaphone</c>…), the front end draws it from its icon set
/// (<c>src/lib/categoryIcons.tsx</c>); an emoji is never stored. <see cref="Normalize"/> also accepts the emoji the old admin screen and the removed PHP
/// <c>?action=</c> API used to send and turns them into their key, so an old client keeps working. Keep the list in step with the front end and with
/// <c>backend/db/008_category_icon_keys.sql</c> (<c>scripts/category-icons.test.mjs</c> compares all three).
/// </summary>
public static class CategoryIcons
{
    public const string Default = "folder";

    /// <summary>The column is VARCHAR(32).</summary>
    public const int MaxLength = 32;

    public static readonly IReadOnlySet<string> Keys = new HashSet<string>(StringComparer.Ordinal)
    {
        "code", "megaphone", "palette", "banknote", "heart-pulse", "book-open", "hard-hat", "truck", "users", "briefcase", "phone", "landmark", "microscope", "scale", "plane", "utensils", "package", "leaf", "ruler", "gamepad-2", "folder", "monitor", "chart-column", "dna", "building-2", "flask-conical",
    };

    /// <summary>Keys are written without the variation selector U+FE0F; <see cref="Normalize"/> removes it from the input before the lookup.</summary>
    private static readonly Dictionary<string, string> LegacyEmoji = new(StringComparer.Ordinal)
    {
        ["💻"] = "code",
        ["📣"] = "megaphone",
        ["🎨"] = "palette",
        ["💰"] = "banknote",
        ["🏥"] = "heart-pulse",
        ["📚"] = "book-open",
        ["🏗"] = "hard-hat",
        ["🚚"] = "truck",
        ["👥"] = "users",
        ["💼"] = "briefcase",
        ["📞"] = "phone",
        ["🏛"] = "landmark",
        ["🔬"] = "microscope",
        ["⚖"] = "scale",
        ["✈"] = "plane",
        ["🍽"] = "utensils",
        ["📦"] = "package",
        ["🌿"] = "leaf",
        ["📐"] = "ruler",
        ["🎮"] = "gamepad-2",
        ["📂"] = "folder",
        ["🖥"] = "monitor",
        ["📊"] = "chart-column",
        ["🧬"] = "dna",
        ["🏦"] = "building-2",
        ["🧪"] = "flask-conical",
    };

    /// <summary>The key for <paramref name="icon"/> (a key, or a legacy emoji with or without its variation selector), or null when it is neither.</summary>
    public static string? Normalize(string? icon)
    {
        if (string.IsNullOrWhiteSpace(icon)) return Default;

        var value = icon.Trim();
        if (Keys.Contains(value)) return value;

        return LegacyEmoji.TryGetValue(value.Replace("\uFE0F", string.Empty, StringComparison.Ordinal), out var key) ? key : null;
    }
}
