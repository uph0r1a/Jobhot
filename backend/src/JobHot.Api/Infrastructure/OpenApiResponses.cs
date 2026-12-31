namespace JobHot.Api.Infrastructure;

/// <summary>Response declarations read by <see cref="OpenApiDocument"/> (API-07). They describe a handler; they do not change what it answers.</summary>
internal static class OpenApiResponses
{
    /// <summary>One <c>ProducesProblem</c> per status the handler itself can answer. 401/403 of a signed-in route and the general errors (413, 415, 429, 500) are not listed.</summary>
    public static RouteHandlerBuilder Problems(this RouteHandlerBuilder builder, params int[] statuses)
    {
        foreach (var status in statuses) builder.ProducesProblem(status);
        return builder;
    }
}
