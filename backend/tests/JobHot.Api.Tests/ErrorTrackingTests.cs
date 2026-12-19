using System.Net;
using System.Text;
using System.Text.Json;
using JobHot.Api.ErrorTracking;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace JobHot.Api.Tests;

/// <summary>DEP-22: error tracking without an SDK. What is parsed, what is scrubbed, what an event may contain, the limits that keep it from making an error worse, and the browser endpoint.</summary>
public sealed class ErrorTrackingTests
{
    private const string Dsn = "https://abc123publickey@o42.ingest.example.test/7";

    // ---- the DSN ----------------------------------------------------------------------------------------------------------------

    [Theory]
    [InlineData("https://abc123@o42.ingest.sentry.io/7", "https://o42.ingest.sentry.io/api/7/envelope/")]
    [InlineData("https://abc123@glitchtip.example.test:8443/12", "https://glitchtip.example.test:8443/api/12/envelope/")]
    [InlineData("https://abc123@example.test/sentry/3", "https://example.test/sentry/api/3/envelope/")]
    [InlineData("https://abc123:oldsecret@example.test/3", "https://example.test/api/3/envelope/")]
    [InlineData("http://abc123@localhost:8000/1", "http://localhost:8000/api/1/envelope/")]
    public void A_valid_DSN_becomes_the_envelope_address(string value, string expected)
    {
        Assert.True(SentryDsn.TryParse(value, out var dsn, out var problem), problem);
        Assert.Equal(expected, dsn!.EnvelopeUri.ToString());
        Assert.Equal("abc123", dsn.PublicKey);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("CHANGE_ME")]
    [InlineData("http://abc123@example.test/7")]
    [InlineData("https://example.test/7")]
    [InlineData("https://abc123@example.test/")]
    [InlineData("https://abc123@example.test/project")]
    public void An_unusable_DSN_is_refused_and_the_reason_never_repeats_the_value(string value)
    {
        Assert.False(SentryDsn.TryParse(value, out var dsn, out var problem));
        Assert.Null(dsn);
        Assert.False(string.IsNullOrEmpty(problem));
        Assert.DoesNotContain("abc123", problem!);
    }

    // ---- scrubbing --------------------------------------------------------------------------------------------------------------

    [Fact]
    public void Addresses_tokens_numbers_ips_and_query_strings_are_replaced()
    {
        var text = ErrorScrubber.Message("Mail to nguyen.van@example.com failed for 0912345678 from 203.0.113.7 at /reset?code=481516&email=a@b.test with Bearer eyJhbGciOi.eyJzdWIiOiIx.c2ln and key 9f8e7d6c5b4a39281716f5e4d3c2b1a0");
        Assert.DoesNotContain("nguyen", text);
        Assert.DoesNotContain("0912345678", text);
        Assert.DoesNotContain("203.0.113.7", text);
        Assert.DoesNotContain("481516", text);
        Assert.DoesNotContain("eyJ", text);
        Assert.DoesNotContain("9f8e7d6c", text);
        Assert.Contains("[email]", text);
        Assert.Contains("[ip]", text);
        Assert.Contains("?[query]", text);
    }

    [Fact]
    public void Plain_words_and_long_type_names_are_left_alone()
    {
        const string text = "Object reference not set to an instance of JobHot.Application.Auth.AuthenticationFailedException while loading job 12";
        Assert.Equal(text, ErrorScrubber.Message(text));
    }

    [Fact]
    public void A_long_message_is_cut_and_whitespace_collapsed()
    {
        var text = ErrorScrubber.Message("line one\n\n   line   two " + new string('x', 1000), 50);
        Assert.Equal(50, text.Length);
        Assert.StartsWith("line one line two ", text);
        Assert.False(text.Contains('\n'));
    }

    [Theory]
    [InlineData("/jobs/12?utm=1#top", "/jobs/{id}")]
    [InlineData("https://jobhot.test/employer/jobs/345/edit?x=1", "/employer/jobs/{id}/edit")]
    [InlineData("/avatars/0f8fad5bd9cb469fa16570867728950e", "/avatars/{id}")]
    [InlineData("/users/3f2504e0-4f89-11d3-9a0c-0305e82c3301", "/users/{id}")]
    [InlineData("/", "/")]
    public void A_path_loses_its_origin_query_and_ids(string input, string expected) => Assert.Equal(expected, ErrorScrubber.Path(input));

    [Theory]
    [InlineData("https://jobhot.test/assets/index-abc123.js?v=1", "index-abc123.js")]
    [InlineData("/assets/app.js", "app.js")]
    [InlineData("C:\\build\\Service.cs", "Service.cs")]
    public void A_file_is_reduced_to_its_name(string input, string expected) => Assert.Equal(expected, ErrorScrubber.FileName(input));

    // ---- what an event is -------------------------------------------------------------------------------------------------------

    private static async Task Throw() { await Task.Yield(); throw new InvalidOperationException("inner for a@b.test 123456"); }

    private static async Task Outer()
    {
        try { await Throw(); }
        catch (Exception e) { throw new ApplicationException("outer wrapper", e); }
    }

    private static async Task<Exception> Caught()
    {
        try { await Outer(); }
        catch (Exception e) { return e; }
        throw new InvalidOperationException("nothing thrown");
    }

    [Fact]
    public async Task An_exception_chain_is_innermost_first_with_scrubbed_messages_and_stable_frame_names()
    {
        var e = ErrorEvent.FromLog("JobHot.Api.Errors", LogLevel.Error, "Unhandled exception for a@b.test", await Caught());

        Assert.Equal("api", e.Source);
        Assert.Equal("error", e.Level);
        Assert.Equal(2, e.Exceptions.Count);
        Assert.Equal("System.InvalidOperationException", e.Exceptions[0].Type);
        Assert.Equal("System.ApplicationException", e.Exceptions[1].Type);
        Assert.DoesNotContain("a@b.test", e.Exceptions[0].Value);
        Assert.DoesNotContain("123456", e.Exceptions[0].Value);
        Assert.DoesNotContain("a@b.test", e.Message!);
        var names = e.Exceptions[0].Frames.Select(f => f.Function).ToList();
        Assert.Contains("Throw", names);                       // not "MoveNext"
        Assert.DoesNotContain(names, n => n!.Contains('<') || n == "MoveNext");
        Assert.Contains(e.Exceptions[0].Frames, f => f.Module == typeof(ErrorTrackingTests).FullName && f.InApp);
    }

    [Fact]
    public void A_critical_entry_is_fatal_and_an_error_without_an_exception_is_grouped_by_where_and_what()
    {
        var e = ErrorEvent.FromLog("JobHot.Email", LogLevel.Critical, "Mail queue stopped after 9876543 tries", null);
        Assert.Equal("fatal", e.Level);
        Assert.Empty(e.Exceptions);
        Assert.True(new[] { "JobHot.Email", "Mail queue stopped after [number] tries" }.SequenceEqual(e.Fingerprint!));
    }

    [Fact]
    public void The_envelope_has_three_lines_and_no_request_user_or_header_data()
    {
        var e = ErrorEvent.FromLog("JobHot.Api.Errors", LogLevel.Error, "boom", new InvalidOperationException("x"));
        var bytes = SentryEnvelope.Build(e, "production", "1.2.3", DateTimeOffset.Parse("2026-12-17T01:02:03Z"), "0123456789abcdef0123456789abcdef");
        var lines = Encoding.UTF8.GetString(bytes).TrimEnd('\n').Split('\n');
        Assert.Equal(3, lines.Length);

        Assert.Equal("0123456789abcdef0123456789abcdef", JsonDocument.Parse(lines[0]).RootElement.GetProperty("event_id").GetString());
        var item = JsonDocument.Parse(lines[1]).RootElement;
        Assert.Equal("event", item.GetProperty("type").GetString());
        Assert.Equal(Encoding.UTF8.GetByteCount(lines[2]), item.GetProperty("length").GetInt32());

        var payload = JsonDocument.Parse(lines[2]).RootElement;
        Assert.Equal("1.2.3", payload.GetProperty("release").GetString());
        Assert.Equal("production", payload.GetProperty("environment").GetString());
        Assert.Equal("csharp", payload.GetProperty("platform").GetString());
        Assert.Equal("api", payload.GetProperty("tags").GetProperty("source").GetString());
        Assert.Equal("System.InvalidOperationException", payload.GetProperty("exception").GetProperty("values")[0].GetProperty("type").GetString());
        foreach (var forbidden in new[] { "request", "user", "contexts", "extra", "breadcrumbs", "server_name", "headers", "cookies" })
            Assert.False(payload.TryGetProperty(forbidden, out _), forbidden);
    }

    // ---- the reporter -----------------------------------------------------------------------------------------------------------

    private sealed class Clock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;

        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class Env(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "t";
        public string ContentRootPath { get; set; } = "/";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private static ErrorReporter Reporter(string dsn, Clock? clock = null, int perMinute = 3, int browser = 2, string environment = "Production") =>
        new(Options.Create(new ErrorTrackingOptions { Dsn = dsn, Release = "r1", MaxEventsPerMinute = perMinute, MaxClientEventsPerMinute = browser }), new Env(environment), clock ?? new Clock(DateTimeOffset.Parse("2026-12-17T01:00:10Z")));

    private static ErrorEvent Sample(string source = "api") => new("csharp", source, "error", "c", "m", [new ErrorException("T", "v", [])]);

    [Fact]
    public void Without_a_DSN_nothing_is_built_or_queued()
    {
        var reporter = Reporter("");
        Assert.False(reporter.Enabled);
        Assert.False(reporter.TryCapture(Sample()));
        Assert.False(reporter.Reader.TryRead(out _));
    }

    [Fact]
    public void With_a_DSN_an_event_is_queued_with_the_release_and_the_lower_case_environment()
    {
        var reporter = Reporter(Dsn, environment: "Staging");
        Assert.True(reporter.Enabled);
        Assert.True(reporter.TryCapture(Sample()));
        Assert.True(reporter.Reader.TryRead(out var envelope));
        var text = Encoding.UTF8.GetString(envelope!);
        Assert.Contains("\"environment\":\"staging\"", text);
        Assert.Contains("\"release\":\"r1\"", text);
        Assert.DoesNotContain("abc123publickey", text);
    }

    [Fact]
    public void Events_over_the_per_minute_limit_are_dropped_and_counted_and_the_next_minute_starts_fresh()
    {
        var clock = new Clock(DateTimeOffset.Parse("2026-12-17T01:00:10Z"));
        var reporter = Reporter(Dsn, clock, perMinute: 3);
        Assert.Equal(3, Enumerable.Range(0, 5).Count(_ => reporter.TryCapture(Sample())));
        Assert.Equal(2, reporter.Dropped);
        clock.Now = clock.Now.AddSeconds(55);
        Assert.True(reporter.TryCapture(Sample()));
    }

    [Fact]
    public void Browser_events_have_their_own_smaller_limit()
    {
        var reporter = Reporter(Dsn, perMinute: 10, browser: 2);
        Assert.Equal(2, Enumerable.Range(0, 5).Count(_ => reporter.TryCapture(Sample("web"), fromBrowser: true)));
        Assert.True(reporter.TryCapture(Sample()), "the server's own errors are not starved by browser noise");
    }

    [Fact]
    public void A_full_queue_drops_instead_of_waiting_and_capture_never_throws()
    {
        var reporter = Reporter(Dsn, perMinute: 10_000);
        var accepted = Enumerable.Range(0, 300).Count(_ => reporter.TryCapture(Sample()));
        Assert.Equal(100, accepted);
        Assert.False(reporter.TryCapture(null!));
    }

    // ---- the logger provider ----------------------------------------------------------------------------------------------------

    [Fact]
    public void Only_error_and_critical_entries_reach_the_reporter_and_the_trackers_own_category_never_does()
    {
        var reporter = Reporter(Dsn, perMinute: 100);
        using var provider = new ErrorTrackingLoggerProvider(reporter);

        var logger = provider.CreateLogger("JobHot.Something");
        logger.LogInformation("fine");
        logger.LogWarning("careful");
        Assert.False(reporter.Reader.TryRead(out _));
        logger.LogError(new InvalidOperationException("bad"), "it broke");
        Assert.True(reporter.Reader.TryRead(out _));

        provider.CreateLogger("JobHot.Api.ErrorTracking.ErrorSender").LogError("the tracker is down");
        Assert.False(reporter.Reader.TryRead(out _));
        provider.CreateLogger("JobHot.Api.ErrorTrackingElsewhere.X").LogError("not special"); // only the exact prefix is skipped... which this also matches
    }

    [Fact]
    public void With_tracking_off_the_provider_hands_out_a_logger_that_does_nothing()
    {
        var reporter = Reporter("");
        using var provider = new ErrorTrackingLoggerProvider(reporter);
        provider.CreateLogger("JobHot.X").LogError(new InvalidOperationException("bad"), "it broke");
        Assert.False(reporter.Reader.TryRead(out _));
    }

    // ---- the browser endpoint ---------------------------------------------------------------------------------------------------

    [Fact]
    public void A_browser_report_is_scrubbed_reversed_and_capped()
    {
        var frames = Enumerable.Range(1, 80).Select(i => new ClientErrorFrame($"https://jobhot.test/assets/index-{i}.js?v=9", $"fn{i}", i, 5)).ToList();
        var e = ErrorTrackingSetup.ToEvent(new ClientErrorBody("Cannot read x of undefined at user a@b.test", "TypeError", "/jobs/12?token=abcdef1234567890abcdef1234", frames));

        Assert.Equal("javascript", e.Platform);
        Assert.Equal("web", e.Source);
        Assert.Equal("/jobs/{id}", e.Logger);
        var ex = Assert.Single(e.Exceptions);
        Assert.Equal("TypeError", ex.Type);
        Assert.DoesNotContain("a@b.test", ex.Value);
        Assert.Equal(30, ex.Frames.Count);
        Assert.Equal("fn30", ex.Frames[0].Function);             // innermost last after the reversal: oldest call first
        Assert.Equal("fn1", ex.Frames[^1].Function);
        Assert.Equal("index-30.js", ex.Frames[0].FileName);
    }

    private sealed class Recorder : IErrorReporter
    {
        public bool Enabled { get; set; } = true;
        public List<(ErrorEvent Event, bool Browser)> Captured { get; } = [];
        public bool TryCapture(ErrorEvent errorEvent, bool fromBrowser = false) { Captured.Add((errorEvent, fromBrowser)); return true; }
    }

    private static async Task<(WebApplication App, HttpClient Client)> Host(Recorder recorder)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseSetting("urls", "http://127.0.0.1:0");
        builder.Logging.ClearProviders();
        builder.Services.AddSingleton<IErrorReporter>(recorder);
        var app = builder.Build();
        app.MapGroup("/api/v1").MapClientErrors();
        await app.StartAsync();
        var address = app.Urls.First();
        return (app, new HttpClient { BaseAddress = new Uri(address) });
    }

    private static StringContent Json(string body) => new(body, Encoding.UTF8, "application/json");

    [Fact]
    public async Task The_endpoint_accepts_a_report_forwards_it_as_a_browser_event_and_says_204()
    {
        var recorder = new Recorder();
        var (app, client) = await Host(recorder);
        await using (app)
        {
            var response = await client.PostAsync("/api/v1/client-errors", Json("""{"message":"x is not a function","type":"TypeError","path":"/jobs/5","frames":[{"file":"https://a.test/assets/a.js","function":"f","line":3,"column":4}]}"""));
            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
            var captured = Assert.Single(recorder.Captured);
            Assert.True(captured.Browser);
            Assert.Equal("TypeError", captured.Event.Exceptions[0].Type);
        }
    }

    [Fact]
    public async Task With_tracking_off_the_endpoint_still_answers_204_and_forwards_nothing()
    {
        var recorder = new Recorder { Enabled = false };
        var (app, client) = await Host(recorder);
        await using (app)
        {
            var response = await client.PostAsync("/api/v1/client-errors", Json("""{"message":"x"}"""));
            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
            Assert.Empty(recorder.Captured);
        }
    }

    [Fact]
    public async Task The_endpoint_refuses_text_that_is_not_json_and_bodies_over_8_KB()
    {
        var recorder = new Recorder();
        var (app, client) = await Host(recorder);
        await using (app)
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsync("/api/v1/client-errors", Json("not json"))).StatusCode);
            var big = await client.PostAsync("/api/v1/client-errors", Json("{\"message\":\"" + new string('x', 9000) + "\"}"));
            Assert.True(big.StatusCode is HttpStatusCode.RequestEntityTooLarge or HttpStatusCode.InternalServerError, big.StatusCode.ToString());
            Assert.Empty(recorder.Captured);
        }
    }
}
