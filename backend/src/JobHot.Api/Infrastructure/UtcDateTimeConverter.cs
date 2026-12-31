using System.Text.Json;
using System.Text.Json.Serialization;

namespace JobHot.Api.Infrastructure;

/// <summary>NEW-32: every instant leaves the API with a Z. The database holds UTC but returns values of unspecified kind, which would be written bare.</summary>
public sealed class UtcDateTimeConverter : JsonConverter<DateTime>
{
    public override DateTime Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) => reader.GetDateTime();

    public override void Write(Utf8JsonWriter writer, DateTime value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value.Kind == DateTimeKind.Local ? value.ToUniversalTime() : DateTime.SpecifyKind(value, DateTimeKind.Utc));
}
