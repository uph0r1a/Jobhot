namespace JobHot.Application.Common;

/// <summary>Page and page-size rules shared by the lists added for API-01: the page is at least 1 (and capped so <c>(page - 1) * size</c> cannot overflow), the size at most 100.</summary>
public static class Paging
{
    public const int MaxPageSize = 100;

    public const int MaxPage = 100_000;

    public static int Page(int? page) => Math.Clamp(page ?? 1, 1, MaxPage);

    public static int Size(int? pageSize, int fallback = 20) => Math.Clamp(pageSize ?? fallback, 1, MaxPageSize);
}
