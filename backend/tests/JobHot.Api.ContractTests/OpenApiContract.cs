using System.Text.Json;

namespace JobHot.Api.ContractTests;

/// <summary>Checks a response against the parts of OpenAPI 3.0 that this document uses: status, $ref, type, nullable, required, properties, items, enum.</summary>
public sealed class OpenApiContract(JsonElement document)
{
    public JsonElement Paths => document.GetProperty("paths");

    public IReadOnlyList<string> Check(JsonElement operation, int status, string body)
    {
        var problems = new List<string>();
        if (!operation.GetProperty("responses").TryGetProperty(status.ToString(System.Globalization.CultureInfo.InvariantCulture), out var response))
        {
            problems.Add($"status {status} is not declared");
            return problems;
        }

        if (!response.TryGetProperty("content", out var content) || !content.TryGetProperty("application/json", out var media)
            || !media.TryGetProperty("schema", out var schema)) return problems;

        using var parsed = JsonDocument.Parse(body);
        Validate(schema, parsed.RootElement, "$", problems);
        return problems;
    }

    private void Validate(JsonElement schema, JsonElement value, string at, List<string> problems)
    {
        var nullable = schema.TryGetProperty("nullable", out var flag) && flag.GetBoolean();
        if (schema.TryGetProperty("$ref", out var reference))
        {
            if (value.ValueKind == JsonValueKind.Null && nullable) return;
            var name = reference.GetString()!.Split('/')[^1];
            Validate(document.GetProperty("components").GetProperty("schemas").GetProperty(name), value, at, problems);
            return;
        }

        if (value.ValueKind == JsonValueKind.Null)
        {
            if (!nullable && schema.TryGetProperty("type", out _)) problems.Add($"{at} is null but not nullable");
            return;
        }

        foreach (var key in new[] { "allOf" })
            if (schema.TryGetProperty(key, out var parts))
                foreach (var part in parts.EnumerateArray()) Validate(part, value, at, problems);

        if (schema.TryGetProperty("enum", out var allowed) && !allowed.EnumerateArray().Any(a => a.ToString() == value.ToString()))
            problems.Add($"{at} = {value} is not in the enum");

        if (!schema.TryGetProperty("type", out var type)) return;
        var matches = type.GetString() switch
        {
            "object" => value.ValueKind == JsonValueKind.Object,
            "array" => value.ValueKind == JsonValueKind.Array,
            "string" => value.ValueKind == JsonValueKind.String,
            "boolean" => value.ValueKind is JsonValueKind.True or JsonValueKind.False,
            "integer" => value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out _),
            "number" => value.ValueKind == JsonValueKind.Number,
            _ => true,
        };
        if (!matches)
        {
            problems.Add($"{at} is {value.ValueKind}, expected {type.GetString()}");
            return;
        }

        if (value.ValueKind == JsonValueKind.Array && schema.TryGetProperty("items", out var items))
        {
            var index = 0;
            foreach (var item in value.EnumerateArray()) Validate(items, item, $"{at}[{index++}]", problems);
        }

        if (value.ValueKind != JsonValueKind.Object) return;
        if (schema.TryGetProperty("required", out var required))
            foreach (var name in required.EnumerateArray())
                if (!value.TryGetProperty(name.GetString()!, out _)) problems.Add($"{at}.{name.GetString()} is missing");
        if (schema.TryGetProperty("properties", out var properties))
            foreach (var property in properties.EnumerateObject())
                if (value.TryGetProperty(property.Name, out var child)) Validate(property.Value, child, $"{at}.{property.Name}", problems);
    }
}
