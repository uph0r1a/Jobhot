using System.Collections;
using System.Reflection;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using JobHot.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing.Patterns;

namespace JobHot.Api.Infrastructure;

/// <summary>Documents a second, multipart shape of a body that is also accepted as JSON (registration with a picture).</summary>
public sealed record FormContract(Type FormType);

/// <summary>
/// The OpenAPI 3.0 description of <c>/api/v1</c> (MIG-02), read from the endpoints themselves: routes, methods, typed path and query parameters, request
/// bodies, the responses a handler declares, who may call each one (authorisation and role metadata) and the DTO schemas. It uses only the ASP.NET Core
/// framework, so no NuGet package is needed (docs/decisions/0009-openapi-and-logging.md). The PHP `?action=` adapter that used to sit next to it is gone (MIG-08).
///
/// Served at <see cref="Path"/> only when <c>OpenApi:Enabled</c> is true (the default in Development, off everywhere else, so a production API does not
/// advertise its routes). A committed copy is <c>docs/api/v1.openapi.json</c>; <c>bash scripts/openapi-v1.sh --check</c> fails when it drifts.
/// </summary>
public static class OpenApiDocument
{
    public const string Path = "/openapi/v1.json";
    private const string ApiPrefix = "/api/v1";
    private static readonly string[] MethodOrder = ["GET", "POST", "PUT", "PATCH", "DELETE"];
    private static readonly JsonSerializerOptions Output = new() { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public static bool IsEnabled(IConfiguration configuration, IHostEnvironment environment) =>
        bool.TryParse(configuration["OpenApi:Enabled"], out var enabled) ? enabled : environment.IsDevelopment();

    public static IEndpointRouteBuilder MapJobHotOpenApi(this IEndpointRouteBuilder app, IConfiguration configuration, IHostEnvironment environment)
    {
        if (!IsEnabled(configuration, environment)) return app;
        app.MapGet(Path, (EndpointDataSource endpoints, HttpContext http) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            return Results.Text(Render(endpoints), "application/json; charset=utf-8");
        }).ExcludeFromDescription();
        return app;
    }

    public static string Render(EndpointDataSource endpoints) => Build(endpoints).ToJsonString(Output) + "\n";

    public static JsonObject Build(EndpointDataSource endpoints)
    {
        var schemas = new SchemaRegistry();
        var paths = new SortedDictionary<string, JsonObject>(StringComparer.Ordinal);
        var operationIds = new HashSet<string>(StringComparer.Ordinal);

        foreach (var endpoint in endpoints.Endpoints.OfType<RouteEndpoint>())
        {
            var raw = endpoint.RoutePattern.RawText ?? "";
            if (!raw.StartsWith(ApiPrefix + "/", StringComparison.Ordinal)) continue;
            // Browser navigations (the Google redirect and callback) are not part of the JSON API.
            if (endpoint.Metadata.GetMetadata<IExcludeFromDescriptionMetadata>() is { ExcludeFromDescription: true }) continue;
            var methods = endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods ?? [];
            var path = ToOpenApiPath(raw);
            if (!paths.TryGetValue(path, out var item)) paths[path] = item = new JsonObject();
            foreach (var method in methods.OrderBy(m => Array.IndexOf(MethodOrder, m)))
            {
                item[method.ToLowerInvariant()] = Operation(endpoint, method, path, schemas, operationIds);
            }
        }

        schemas.AddProblemDetails();
        var document = new JsonObject
        {
            ["openapi"] = "3.0.3",
            ["info"] = new JsonObject
            {
                ["title"] = "JobHot API",
                ["version"] = "v1",
                ["description"] = "The REST API of JobHot. Generated from the endpoints (backend/src/JobHot.Api/Infrastructure/OpenApiDocument.cs): do not edit by hand. "
                    + "Every error is an RFC 7807 problem with a stable `code`. Sign-in, registration, password reset, contact and rating are rate limited (429). "
                    + "Write requests from a browser must come from an allowed origin and carry `X-JobHot-Client: web` when they use the session cookie.",
            },
            ["servers"] = new JsonArray(new JsonObject { ["url"] = "/" }),
            ["paths"] = new JsonObject(paths.Select(p => KeyValuePair.Create(p.Key, (JsonNode?)p.Value))),
            ["components"] = new JsonObject
            {
                ["schemas"] = schemas.ToJson(),
                ["securitySchemes"] = new JsonObject
                {
                    ["bearer"] = new JsonObject { ["type"] = "http", ["scheme"] = "bearer", ["bearerFormat"] = "JWT", ["description"] = "For scripts and tests." },
                    ["sessionCookie"] = new JsonObject
                    {
                        ["type"] = "apiKey", ["in"] = "cookie", ["name"] = SessionCookie.SecureName,
                        ["description"] = "HttpOnly session cookie set by sign-in for the web client (`" + SessionCookie.PlainName + "` over plain http in development).",
                    },
                },
            },
        };
        return document;
    }

    private static JsonObject Operation(RouteEndpoint endpoint, string method, string path, SchemaRegistry schemas, HashSet<string> operationIds)
    {
        var handler = endpoint.Metadata.GetMetadata<MethodInfo>();
        var secured = endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Count > 0 && endpoint.Metadata.GetMetadata<IAllowAnonymous>() is null;
        var roles = endpoint.Metadata.GetMetadata<RequiredRolesMetadata>();
        var accepts = endpoint.Metadata.GetMetadata<IAcceptsMetadata>();
        var segments = path[ApiPrefix.Length..].Trim('/').Split('/');

        var operation = new JsonObject
        {
            ["operationId"] = UniqueId(endpoint.Metadata.GetMetadata<IEndpointNameMetadata>()?.EndpointName ?? DefaultId(method, segments), operationIds),
            ["tags"] = new JsonArray(segments[0]),
        };

        var parameters = new JsonArray();
        var routeTypes = RouteParameterTypes(endpoint.RoutePattern);
        foreach (var name in endpoint.RoutePattern.Parameters.Select(p => p.Name))
        {
            parameters.Add(Parameter(name, "path", true, schemas.Schema(routeTypes.GetValueOrDefault(name, typeof(string)))));
        }
        if (handler is not null)
        {
            foreach (var parameter in handler.GetParameters()) AddQuery(parameter, endpoint.RoutePattern, accepts, parameters, schemas);
        }
        if (parameters.Count > 0) operation["parameters"] = parameters;

        if (accepts?.RequestType is { } bodyType)
        {
            var content = new JsonObject { [accepts.ContentTypes.FirstOrDefault() ?? "application/json"] = new JsonObject { ["schema"] = schemas.Schema(bodyType) } };
            if (endpoint.Metadata.GetMetadata<FormContract>() is { } form) content["multipart/form-data"] = new JsonObject { ["schema"] = schemas.Schema(form.FormType) };
            operation["requestBody"] = new JsonObject { ["required"] = !accepts.IsOptional, ["content"] = content };
        }

        var responses = new JsonObject();
        foreach (var produced in endpoint.Metadata.GetOrderedMetadata<IProducesResponseTypeMetadata>())
        {
            var code = produced.StatusCode.ToString(System.Globalization.CultureInfo.InvariantCulture);
            var response = new JsonObject { ["description"] = Describe(produced.StatusCode) };
            if (produced.Type is { } type && type != typeof(void))
            {
                var content = new JsonObject();
                foreach (var contentType in produced.ContentTypes.DefaultIfEmpty("application/json")) content[contentType] = new JsonObject { ["schema"] = schemas.Schema(type) };
                response["content"] = content;
            }
            responses[code] = response;
        }
        if (responses.Count == 0) responses["200"] = new JsonObject { ["description"] = "Success (the handler does not declare a body type)." };
        if (secured)
        {
            responses["401"] ??= ProblemResponse("Not signed in, or the session is no longer valid.");
            responses["403"] ??= ProblemResponse("The account is suspended, or its role may not call this route.");
        }
        responses["default"] = ProblemResponse("Problem details with a stable `code`.");
        operation["responses"] = responses;

        if (secured)
        {
            operation["security"] = new JsonArray(
                new JsonObject { ["bearer"] = new JsonArray() }, new JsonObject { ["sessionCookie"] = new JsonArray() });
            var allowed = roles is { Roles.Count: > 0 } ? roles.Roles : Enum.GetValues<UserRole>();
            operation["x-roles"] = new JsonArray(allowed.Select(r => (JsonNode?)JsonValue.Create(r.ToDb())).ToArray());
        }
        else
        {
            operation["security"] = new JsonArray();
        }
        if (endpoint.Metadata.GetMetadata<IRequestSizeLimitMetadata>()?.MaxRequestBodySize is { } limit) operation["x-max-request-body-bytes"] = limit;
        return operation;
    }

    private static void AddQuery(ParameterInfo parameter, RoutePattern pattern, IAcceptsMetadata? accepts, JsonArray target, SchemaRegistry schemas)
    {
        var type = parameter.ParameterType;
        if (pattern.GetParameter(parameter.Name ?? "") is not null) return;
        if (parameter.GetCustomAttribute<FromServicesAttribute>() is not null || parameter.GetCustomAttribute<FromBodyAttribute>() is not null) return;
        if (parameter.GetCustomAttribute<AsParametersAttribute>() is not null)
        {
            var constructor = type.GetConstructors().OrderByDescending(c => c.GetParameters().Length).FirstOrDefault();
            foreach (var inner in constructor?.GetParameters() ?? []) AddQuery(inner, pattern, accepts, target, schemas);
            return;
        }
        if (!IsSimple(type)) return;
        var name = parameter.GetCustomAttribute<FromQueryAttribute>()?.Name ?? parameter.Name ?? "";
        var required = !parameter.HasDefaultValue && !parameter.IsOptional && Nullable.GetUnderlyingType(type) is null && !new NullabilityInfoContext().Create(parameter).WriteState.Equals(NullabilityState.Nullable) && type.IsValueType;
        target.Add(Parameter(JsonNamingPolicy.CamelCase.ConvertName(name), "query", required, schemas.Schema(type)));
    }

    private static JsonObject Parameter(string name, string location, bool required, JsonNode schema) =>
        new() { ["name"] = name, ["in"] = location, ["required"] = required, ["schema"] = schema };

    private static JsonObject ProblemResponse(string description) => new()
    {
        ["description"] = description,
        ["content"] = new JsonObject { ["application/problem+json"] = new JsonObject { ["schema"] = new JsonObject { ["$ref"] = "#/components/schemas/ProblemDetails" } } },
    };

    private static string Describe(int status) => status switch
    {
        200 => "Success", 201 => "Created", 202 => "Accepted", 204 => "Success, no body", 400 => "Invalid input", 401 => "Not signed in", 403 => "Forbidden", 404 => "Not found",
        409 => "Conflict", 429 => "Too many requests", _ => "Response",
    };

    private static string ToOpenApiPath(string raw) =>
        Regex.Replace(raw, @"\{\*{0,2}([^}:?=]+)[^}]*\}", "{$1}");

    private static Dictionary<string, Type> RouteParameterTypes(RoutePattern pattern)
    {
        var types = new Dictionary<string, Type>(StringComparer.Ordinal);
        foreach (Match match in Regex.Matches(pattern.RawText ?? "", @"\{\*{0,2}([^}:?=]+)(?::([a-z]+))?[^}]*\}"))
        {
            types[match.Groups[1].Value] = match.Groups[2].Value switch { "int" => typeof(int), "long" => typeof(long), "guid" => typeof(Guid), "bool" => typeof(bool), _ => typeof(string) };
        }
        return types;
    }

    private static string DefaultId(string method, string[] segments)
    {
        var words = segments.Select(s => s.StartsWith('{') ? "By" + Pascal(s.Trim('{', '}')) : Pascal(s));
        return method.ToLowerInvariant() + string.Concat(words);
    }

    private static string Pascal(string text) =>
        string.Concat(Regex.Split(text, "[^A-Za-z0-9]+").Where(w => w.Length > 0).Select(w => char.ToUpperInvariant(w[0]) + w[1..]));

    private static string UniqueId(string id, HashSet<string> used)
    {
        var candidate = id;
        for (var i = 2; !used.Add(candidate); i++) candidate = id + i;
        return candidate;
    }

    internal static bool IsSimple(Type type)
    {
        type = Nullable.GetUnderlyingType(type) ?? type;
        return type.IsPrimitive || type.IsEnum || type == typeof(string) || type == typeof(decimal) || type == typeof(DateTime) || type == typeof(DateTimeOffset)
            || type == typeof(DateOnly) || type == typeof(Guid);
    }

    /// <summary>Turns CLR types into JSON schemas; object types become named components (so a DTO used twice is described once).</summary>
    private sealed class SchemaRegistry
    {
        private readonly SortedDictionary<string, JsonNode> components = new(StringComparer.Ordinal);
        private readonly Dictionary<Type, string> names = [];
        private readonly NullabilityInfoContext nullability = new();

        public JsonNode Schema(Type type)
        {
            var nullable = Nullable.GetUnderlyingType(type);
            if (nullable is not null) return WithNullable(Schema(nullable));
            if (type == typeof(string)) return new JsonObject { ["type"] = "string" };
            if (type == typeof(bool)) return new JsonObject { ["type"] = "boolean" };
            if (type == typeof(int) || type == typeof(short) || type == typeof(byte)) return new JsonObject { ["type"] = "integer", ["format"] = "int32" };
            if (type == typeof(long)) return new JsonObject { ["type"] = "integer", ["format"] = "int64" };
            if (type == typeof(double)) return new JsonObject { ["type"] = "number", ["format"] = "double" };
            if (type == typeof(float)) return new JsonObject { ["type"] = "number", ["format"] = "float" };
            if (type == typeof(decimal)) return new JsonObject { ["type"] = "number" };
            if (type == typeof(DateTime) || type == typeof(DateTimeOffset)) return new JsonObject { ["type"] = "string", ["format"] = "date-time" };
            if (type == typeof(DateOnly)) return new JsonObject { ["type"] = "string", ["format"] = "date" };
            if (type == typeof(Guid)) return new JsonObject { ["type"] = "string", ["format"] = "uuid" };
            if (type == typeof(IFormFile)) return new JsonObject { ["type"] = "string", ["format"] = "binary" }; // an uploaded file
            if (type == typeof(Stream)) return new JsonObject { ["type"] = "string", ["format"] = "binary" }; // a file: an avatar or a CV
            if (type == typeof(ProblemDetails)) return new JsonObject { ["$ref"] = "#/components/schemas/ProblemDetails" }; // described once, by AddProblemDetails
            if (type.IsEnum) return new JsonObject { ["type"] = "string", ["enum"] = new JsonArray(Enum.GetNames(type).Select(n => (JsonNode?)JsonValue.Create(n)).ToArray()) };
            if (type == typeof(object) || type == typeof(JsonElement) || type == typeof(JsonNode)) return new JsonObject();
            if (type.IsArray) return new JsonObject { ["type"] = "array", ["items"] = Schema(type.GetElementType()!) };
            if (TryDictionaryValue(type, out var valueType)) return new JsonObject { ["type"] = "object", ["additionalProperties"] = Schema(valueType) };
            if (TryElement(type, out var element)) return new JsonObject { ["type"] = "array", ["items"] = Schema(element) };
            return Reference(type);
        }

        private static JsonNode WithNullable(JsonNode schema)
        {
            if (schema is JsonObject o && o["$ref"] is not null) return new JsonObject { ["nullable"] = true, ["allOf"] = new JsonArray(o) };
            schema["nullable"] = true;
            return schema;
        }

        private static bool TryElement(Type type, out Type element)
        {
            element = typeof(object);
            if (type == typeof(string) || !typeof(IEnumerable).IsAssignableFrom(type)) return false;
            var enumerable = new[] { type }.Concat(type.GetInterfaces()).FirstOrDefault(i => i.IsGenericType && i.GetGenericTypeDefinition() == typeof(IEnumerable<>));
            if (enumerable is null) return false;
            element = enumerable.GetGenericArguments()[0];
            return true;
        }

        private static bool TryDictionaryValue(Type type, out Type value)
        {
            value = typeof(object);
            var dictionary = new[] { type }.Concat(type.GetInterfaces())
                .FirstOrDefault(i => i.IsGenericType && (i.GetGenericTypeDefinition() == typeof(IDictionary<,>) || i.GetGenericTypeDefinition() == typeof(IReadOnlyDictionary<,>)));
            if (dictionary is null) return false;
            value = dictionary.GetGenericArguments()[1];
            return true;
        }

        private JsonNode Reference(Type type)
        {
            if (!names.TryGetValue(type, out var name))
            {
                name = NameOf(type);
                names[type] = name;
                components[name] = new JsonObject(); // placeholder first: a type that refers to itself must not recurse forever
                components[name] = Object(type);
            }
            return new JsonObject { ["$ref"] = "#/components/schemas/" + name };
        }

        private JsonObject Object(Type type)
        {
            var properties = new JsonObject();
            var required = new JsonArray();
            var optional = type.GetConstructors().SelectMany(c => c.GetParameters()).Where(p => p.HasDefaultValue).Select(p => p.Name).ToHashSet();
            foreach (var property in type.GetProperties(BindingFlags.Public | BindingFlags.Instance).Where(p => p.GetMethod is { IsPublic: true } && p.GetIndexParameters().Length == 0))
            {
                if (property.GetCustomAttribute<JsonIgnoreAttribute>() is { Condition: JsonIgnoreCondition.Always }) continue;
                var name = property.GetCustomAttribute<JsonPropertyNameAttribute>()?.Name ?? JsonNamingPolicy.CamelCase.ConvertName(property.Name);
                var schema = Schema(property.PropertyType);
                if (property.GetCustomAttribute<WireValuesAttribute>() is { } wire && schema is JsonObject text)
                {
                    text["enum"] = new JsonArray(wire.Values.Select(v => (JsonNode?)JsonValue.Create(v)).ToArray());
                }
                var isNullable = Nullable.GetUnderlyingType(property.PropertyType) is not null
                    || (!property.PropertyType.IsValueType && nullability.Create(property).ReadState == NullabilityState.Nullable);
                if (isNullable && schema is JsonObject s && s["nullable"] is null)
                {
                    schema = WithNullable(schema);
                }
                properties[name] = schema;
                // A record parameter with a default may be left out of a request body.
                if (!isNullable && !optional.Contains(property.Name)) required.Add(name);
            }
            var result = new JsonObject { ["type"] = "object", ["properties"] = properties };
            if (required.Count > 0) result["required"] = required;
            return result;
        }

        private static string NameOf(Type type)
        {
            if (!type.IsGenericType) return type.Name.Replace('+', '.');
            var baseName = type.Name[..type.Name.IndexOf('`')];
            return baseName + "Of" + string.Concat(type.GetGenericArguments().Select(NameOf));
        }

        public void AddProblemDetails() => components["ProblemDetails"] = new JsonObject
        {
            ["type"] = "object",
            ["description"] = "RFC 7807. `code` is a stable identifier the client can translate (for example `auth.session_invalid`).",
            ["properties"] = new JsonObject
            {
                ["type"] = new JsonObject { ["type"] = "string" },
                ["title"] = new JsonObject { ["type"] = "string" },
                ["status"] = new JsonObject { ["type"] = "integer", ["format"] = "int32" },
                ["detail"] = new JsonObject { ["type"] = "string" },
                ["instance"] = new JsonObject { ["type"] = "string" },
                ["code"] = new JsonObject { ["type"] = "string" },
                ["traceId"] = new JsonObject { ["type"] = "string" },
            },
        };

        public JsonObject ToJson() => new(components.Select(c => KeyValuePair.Create(c.Key, (JsonNode?)c.Value)));
    }
}
