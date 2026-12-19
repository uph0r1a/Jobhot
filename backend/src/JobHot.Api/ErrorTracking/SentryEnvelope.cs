using System.Text;
using System.Text.Json;

namespace JobHot.Api.ErrorTracking;

/// <summary>Writes an <see cref="ErrorEvent"/> in the Sentry envelope format, which Sentry and GlitchTip both accept at <c>/api/&lt;project&gt;/envelope/</c>.</summary>
public static class SentryEnvelope
{
    public const string ContentType = "application/x-sentry-envelope";

    public static byte[] Build(ErrorEvent e, string environment, string release, DateTimeOffset now, string eventId)
    {
        var payload = Payload(e, environment, release, now, eventId);
        var header = JsonSerializer.SerializeToUtf8Bytes(new { event_id = eventId, sent_at = now.UtcDateTime.ToString("o") });
        var item = JsonSerializer.SerializeToUtf8Bytes(new { type = "event", length = payload.Length });

        using var body = new MemoryStream();
        body.Write(header);
        body.WriteByte((byte)'\n');
        body.Write(item);
        body.WriteByte((byte)'\n');
        body.Write(payload);
        body.WriteByte((byte)'\n');
        return body.ToArray();
    }

    internal static byte[] Payload(ErrorEvent e, string environment, string release, DateTimeOffset now, string eventId)
    {
        using var stream = new MemoryStream();
        using (var w = new Utf8JsonWriter(stream))
        {
            w.WriteStartObject();
            w.WriteString("event_id", eventId);
            w.WriteString("timestamp", now.UtcDateTime.ToString("o"));
            w.WriteString("platform", e.Platform);
            w.WriteString("level", e.Level);
            if (e.Logger is not null) w.WriteString("logger", e.Logger);
            w.WriteString("release", release);
            w.WriteString("environment", environment);
            if (!string.IsNullOrEmpty(e.Message))
            {
                w.WriteStartObject("message");
                w.WriteString("formatted", e.Message);
                w.WriteEndObject();
            }

            if (e.Exceptions.Count > 0)
            {
                w.WriteStartObject("exception");
                w.WriteStartArray("values");
                foreach (var ex in e.Exceptions)
                {
                    w.WriteStartObject();
                    w.WriteString("type", ex.Type);
                    w.WriteString("value", ex.Value);
                    if (ex.Frames.Count > 0)
                    {
                        w.WriteStartObject("stacktrace");
                        w.WriteStartArray("frames");
                        foreach (var f in ex.Frames)
                        {
                            w.WriteStartObject();
                            if (f.Module is not null) w.WriteString("module", f.Module);
                            if (f.Function is not null) w.WriteString("function", f.Function);
                            if (f.FileName is not null) w.WriteString("filename", f.FileName);
                            if (f.Line is { } line) w.WriteNumber("lineno", line);
                            if (f.Column is { } col) w.WriteNumber("colno", col);
                            w.WriteBoolean("in_app", f.InApp);
                            w.WriteEndObject();
                        }

                        w.WriteEndArray();
                        w.WriteEndObject();
                    }

                    w.WriteEndObject();
                }

                w.WriteEndArray();
                w.WriteEndObject();
            }

            if (e.Fingerprint is { Count: > 0 })
            {
                w.WriteStartArray("fingerprint");
                foreach (var part in e.Fingerprint) w.WriteStringValue(part);
                w.WriteEndArray();
            }

            w.WriteStartObject("tags");
            w.WriteString("source", e.Source);
            w.WriteEndObject();
            w.WriteStartObject("sdk");
            w.WriteString("name", "jobhot.errors");
            w.WriteString("version", "1");
            w.WriteEndObject();
            w.WriteEndObject();
        }

        return stream.ToArray();
    }

    public static string Auth(SentryDsn dsn) => $"Sentry sentry_version=7, sentry_client=jobhot-errors/1, sentry_key={dsn.PublicKey}";

    internal static string Text(byte[] envelope) => Encoding.UTF8.GetString(envelope);
}
