# ADR 0001 — How the PHP back end moves to ASP.NET Core

Status: accepted · decision 3 was overruled by the owner on 2026-11-30 (EF Core stays in the plan) — see ADR 0002

## Context

`server/index.php` is one 1,000-line file with 38 `?action=` endpoints, a hand-rolled unsigned token (SEC-01), a committed
database root account and SMTP password (SEC-03) and no tests. TODO §9 plans a move to ASP.NET Core. The front end already
talks to one URL (`/server/index.php`), and the Vite dev proxy can point it at any back end via `JOBHOT_API`.

## Decisions

1. **Strangler migration, not a big bang.** The new API (`backend/`, .NET 10 LTS) serves the target REST routes
   (`/api/v1/...`) *and* a thin compatibility adapter at `/index.php?action=…` with the PHP envelope and field names.
   Both call the same application services. The front end switches with `JOBHOT_API=http://127.0.0.1:8082`; unmigrated
   actions answer `501` so a parallel run shows exactly what is missing. The adapter is deleted at the end (TODO §9 step 8).
2. **Tokens: the framework's bearer-token scheme (`AddBearerToken`), not a JWT package and not hand-rolled.** Tickets are
   signed + encrypted by ASP.NET Core Data Protection; no secret lives in source. The key ring is persisted via
   `DataProtection:KeysPath` (it must be shared by every instance). Interim lifetime is 8 h (`Auth:AccessTokenMinutes`)
   because the front end has no refresh flow yet; SEC-09 wants 15 min + refresh/cookie, which is a later slice.
   Trade-off: tokens are opaque (the client cannot read claims — it must call `GET /api/v1/me`, which is what SEC-10 asks anyway).
3. **Data access: EF Core + the Pomelo MySQL provider behind repository ports** (revised 2026-11-30; slice 1 had used MySqlConnector + SQL
   and the owner kept EF Core in the plan). Versions and the Pomelo constraint: ADR 0002. `Application` only sees interfaces
   (`IJobRepository`…); entities and `JobHotDbContext` are `internal` to `JobHot.Infrastructure` and map the *legacy* schema as
   it is. Code-first migrations arrive with the schema redesign (TODO §9 step 3).
4. **Passwords stay bcrypt (BCrypt.Net-Next, work factor 12)** so a user created by one back end can sign in on the other
   (verified by the contract test). Moving to Identity PBKDF2/Argon2id with upgrade-on-login is TODO §9 step 4.
5. **Layers:** `Domain` (records, enums) ← `Application` (services, ports, `Result`) ← `Infrastructure` (MySQL, bcrypt, e-mail)
   ← `Api` (endpoints, auth, rate limiting, headers). Application has no framework dependency.
6. **Central package management** (`Directory.Packages.props`): MySqlConnector 2.4.0, BCrypt.Net-Next 4.0.3. Warnings are errors.

## Intentional differences from the PHP behaviour

| Area | PHP | .NET | Why |
|---|---|---|---|
| Public jobs | returns `pending`/`closed` too | only `active` (list, detail, related) | SEC-05 |
| `get-job` id ≤ 0 | only `0` is rejected (`-1` → 404) | every id ≤ 0 → 400 | correctness |
| Job order ties | arbitrary | `created_at DESC, id ASC` | deterministic, equals PHP's observed order |
| Keyword search | `%`/`_` act as wildcards | escaped | correctness |
| Errors | PDO messages can leak | generic message, details only in logs | SEC-13 |
| Token | unsigned `payload.signature` | Data-Protection ticket; forged tokens → 401 | SEC-01 |
| Sign-in / sign-up | unlimited | 10 / min / IP (429 + `Retry-After`) | SEC-06 |
| Registration | any string accepted as avatar, no length limits | image data-URL only, name/company/industry length checks, 72-byte password cap | SEC-12, BUG-24 stop-gaps |
| Welcome e-mail | sent with committed SMTP credentials | **not sent yet** (logged only) | SEC-03; MailKit sender is a later slice |
| Categories fallback | invents four categories when empty | returns the real (possibly empty) list | no fake data |
| Headers | none | nosniff, DENY, no-referrer, CSP `default-src 'none'`, `Cache-Control: no-store`, HSTS outside dev | SEC-18 |

## Consequences / not done in slice 1

- Migrated: `get-jobs`, `get-job`, `get-categories`, `get-stats`, `login`, `register` (+ `GET /api/v1/me`, `/health/live`, `/health/ready`).
  The other 32 actions are listed in `backend/README.md`.
- **No automated .NET tests yet.** The sandbox this was written in cannot reach NuGet, so xunit could not be restored.
  Verification so far is `backend/contract/compare_backends.py` (96 checks, PHP vs .NET on one database). An xunit project
  with `WebApplicationFactory` + a real MariaDB (Testcontainers) is the next item.
- The .NET code was compiled and run in that sandbox against MySqlConnector 2.4.0 and BCrypt.Net-Next 4.0.3 **built from their
  GitHub sources**; the first `dotnet restore` on a normal machine pulls the same versions from NuGet. Treat that restore as the
  first thing to confirm.
- No OpenAPI document (Microsoft.AspNetCore.OpenApi is a NuGet package; since MIG-02 the API builds one itself, ADR 0009), no Dockerfile, no CI, no EF migrations, no refresh tokens.
