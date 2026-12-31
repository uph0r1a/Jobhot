using JobHot.Domain;

namespace JobHot.Api.Infrastructure;

/// <summary>
/// The values a string property of a response can hold, taken from the C# enum behind it, for the OpenAPI document (TS-06). Documentation only: nothing is
/// validated or serialised differently. A new enum member reaches the document, and from it the front end's types, without a second list to edit.
/// </summary>
[AttributeUsage(AttributeTargets.Property)]
public sealed class WireValuesAttribute(Type enumType, params object[] except) : Attribute
{
    public IReadOnlyList<string> Values { get; } = Enum.GetValues(enumType).Cast<object>().Where(value => !except.Contains(value)).Select(Wire).ToArray();

    private static string Wire(object value) => value switch
    {
        UserRole role => role.ToDb(),
        UserStatus status => status.ToDb(),
        JobStatus status => status.ToDb(),
        ApplicationStatus status => status.ToDb(),
        _ => throw new ArgumentException($"No wire form for {value.GetType().Name}."),
    };
}
