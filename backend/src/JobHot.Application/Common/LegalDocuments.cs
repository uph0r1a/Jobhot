namespace JobHot.Application.Common;

/// <summary>
/// The version of the terms and privacy policy a new account agreed to (SEC-20, GO-07). It is the publication date of the text in
/// <c>src/pages/Privacy.tsx</c> and <c>Terms.tsx</c>, and it MUST equal <c>LEGAL_VERSION</c> in <c>src/lib/legal.ts</c> (a test compares them).
/// Change it whenever either text changes in substance; existing accounts keep the version they agreed to.
/// </summary>
public static class LegalDocuments
{
    public const string Version = "2026-12-06";
}
