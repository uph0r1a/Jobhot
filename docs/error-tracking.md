# Error tracking with grouping (DEP-22)

An error tracker groups the same error into one issue, counts it, and says in which release it first appeared. JobHot sends errors to **Sentry (hosted) or GlitchTip (self-hosted)** — both accept the same protocol — without either vendor's SDK. Off by default: with no DSN nothing is built, queued or sent.

## 1. Decision: hosted free tier first, self-hosted later if needed

| | Hosted (Sentry or GlitchTip's own hosted service) | Self-hosted GlitchTip on the VPS |
|---|---|---|
| Work for you | An account and a DSN; nothing to run | One more compose stack (web, worker, its own database, Redis or Valkey), its updates, its backups |
| Memory on the VPS | None | Real: it competes with the API and MariaDB on a small server (`docs/capacity.md`) |
| Where the data goes | A third party, probably outside Vietnam: the privacy text must name it (section 5) | Stays on your server |
| Cost | Free plans exist but have an event limit that changes: **read the current limits on the vendor's pricing page before relying on one** | The VPS you already pay for |

**Start hosted.** A site with few visitors produces few errors, and the memory of a small VPS is better spent on the API and the database. The code only needs a DSN, so moving to GlitchTip later is a configuration change (a new DSN), not a code change. Move when the free limit is hit or when the privacy decision says the data must stay on your server.

## 2. Why there is no SDK

`Sentry.AspNetCore` and `@sentry/react` are packages, and the machine that wrote this could not reach NuGet. More important, an SDK attaches a lot by default (request URL and query, headers, user address, breadcrumbs, breadcrumbed clicks). Here a small sender (`backend/src/JobHot.Api/ErrorTracking/`) builds the event itself, so what leaves the server is exactly the list in section 4 and nothing else. The browser does not talk to the tracker at all: it posts to the API (`POST /api/v1/client-errors`), and the API scrubs and forwards. That keeps the DSN on the server, keeps the visitor's address away from the tracker, and needs no new origin in the Content-Security-Policy.

## 3. Set it up

1. Create a project: **Sentry** (a "ASP.NET Core"/generic project) or **GlitchTip** (a project). Make **two projects**, one for production and one for staging; staging must not share production's DSN (`deploy/ops.sh` refuses a staging env file with a production DSN, like any other shared secret).
2. Copy the project's **DSN** (`https://<key>@<host>/<project id>`).
3. Put it in the env file on the server, mode 600, next to the other secrets: `ErrorTracking__Dsn=…` in `deploy/production.env` (and the staging DSN in `deploy/staging.env`). It is a secret: not in git, not in a chat, not in `VITE_*` (the front end never needs it).
4. Deploy (`make deploy`). The API refuses to start if the DSN is malformed (the message says what is wrong, never the value). An empty DSN is valid and means "off".
5. **Prove it** (nothing is real until you see it arrive):
   - Browser path: on the deployed site open the developer console and run `setTimeout(() => { throw new Error('tracker test') })`. Within a minute an issue "tracker test" appears with type `Error` and the tag `source: web`.
   - Server path: the tracker receives every log entry of level Error or Critical. Trigger one deliberately on staging (for example call an endpoint with a broken database connection) and look for the issue with the tag `source: api`.
   - Then check the event in the tracker: its details must show **no** URL query, cookie, header, IP address or user (section 4).

Settings (`.env.example`, all optional except the DSN): `ErrorTracking__Release` (set from the deployed tag by the compose file), `ErrorTracking__MaxEventsPerMinute` (default 30), `ErrorTracking__MaxClientEventsPerMinute` (default 10), `RateLimiting__ClientErrorPermitsPerHour` (default 60 per address).

## 4. What is and is not sent

**Sent:** the exception type, its message and the chain of inner exceptions, the stack as method name, module, file and line, the log category, the level, the environment (`production`/`staging`), the **release** (the deployed tag), and the tag `source` (`api` or `web`). For the browser also the page **path** with ids replaced (`/jobs/{id}`), without query or fragment.

**Never sent:** request URL or query string, request body, form values, headers, cookies, tokens, the user, the visitor's IP address (the browser's request ends at our API), breadcrumbs, the machine name. The event type has no field for them; they cannot be added by accident.

**Scrubbed as a net:** in every message, e-mail addresses, JWTs, long token-like strings, IPv4 addresses, numbers of six or more digits and query strings are replaced (`[email]`, `[token]`, `[ip]`, `[number]`, `?[query]`) before the event is built. A browser report is also trimmed client-side (query removed from file names) and again on the server.

**Limits that keep reporting from making an outage worse:** at most 30 events a minute from the API and 10 from browsers, a queue of 100, a 5-second timeout, no retry, 8 KB maximum for a browser report, 60 browser reports an hour per address, 5 per page load, one per distinct error per page. When the tracker is down the API logs at most one warning a minute (no address) and carries on.

## 5. Privacy text (NEW-146): the processor must be named

When the DSN is set, error events (technical details, possibly a fragment of an error message) are sent to the tracker's company, which is a **processor** of personal data in the legal sense even though the events are scrubbed. `NEW-146` (the processor and cross-border list in the privacy text) must name it, and the lawyer reviewing the text (`NEW-145`) decides whether the scrubbed event still counts as personal data and what the wording must say. That is a legal decision and is not made here. If you turn tracking on before the privacy text is final, treat the text as incomplete.

## 6. Reading it: grouping and releases

- **Grouping:** events with an exception are grouped by the tracker from the stack (module, function, in-app frames), which is why the sender reports method names without the compiler's `MoveNext`/`<>d__` noise. An error logged without an exception is grouped by `[log category, scrubbed message]`, so "Mail queue stopped after [number] tries" is one issue however many tries.
- **First seen in release X:** each event carries the deployed tag; the tracker's release view lists issues first seen in it. `make rollback` changes the tag, so the issue list shows what a bad release introduced.
- **Regressions:** mark an issue resolved in the tracker; a new event after that reopens it.
- **Alerts:** use the tracker's own alert rule ("a new issue appears") for email or the chat you already use. `deploy/monitor.sh` stays as the safety net: it works when the tracker, or the network to it, is down (`docs/monitoring.md`).

## 7. Tests and what is not verified

Run: `dotnet test backend/JobHot.slnx` (`ErrorTrackingTests`, `RateLimitingTests`), `npx vitest run src/lib/errorReporting.test.ts scripts/error-tracking.test.mjs`.

On 2026-12-17 the C# files were compiled with warnings as errors and their 37 tests run in a scratch project against the real ASP.NET Core 10 framework (the full solution could not restore NuGet packages there). **Not verified:** a real Sentry or GlitchTip accepting the envelope (the format follows the documented envelope and store protocol; the proof is section 3 step 5), the real browser stack formats beyond the Chrome and Firefox samples in the tests, and `dotnet test` of the whole solution. Those are in `TEST.md`.
