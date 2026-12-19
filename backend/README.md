# JobHot API (ASP.NET Core, .NET 10)

Slice 1 of the PHP → ASP.NET Core migration. Decisions and trade-offs: [`docs/decisions/0001-dotnet-migration-approach.md`](../docs/decisions/0001-dotnet-migration-approach.md).

```
src/JobHot.Domain          records + enums (no dependencies)
src/JobHot.Application     services, ports (interfaces), Result — no framework dependency
src/JobHot.Infrastructure  EF Core (Pomelo) DbContext + repositories, bcrypt, queued e-mail (SMTP or log), keyed hasher, health check
src/JobHot.Api             endpoints (/api/v1 + legacy /index.php adapter), auth, rate limiting, headers
tests/                     xUnit tests of the Application services (in-memory fakes); schema_check.py (real MariaDB); e2e/ (HTTP, in-memory)
contract/                  compare_backends.py — PHP vs .NET contract test
```

## Database

The schema is the legacy `server/jobhot.sql` plus forward-only patches in `backend/db/*.sql`, applied in file-name order: `001_contact_messages`, `002_password_resets`, `003_session_revocation_and_audit`, `004_job_status_default_pending` (a `jobs.status` default of `pending`; `004_schema_redesign` sets the same default, so the order of the two 004 files does not matter), `004_schema_redesign` (MIG-03: `employers` + `jobs.company_id`, structured salary, soft delete, `stored_files`, `refresh_tokens`, `email_verifications`, indexes, UTC defaults, merged categories — ADR 0006), `005_users_columns_and_collation` and `006_consent_record` (consent version and time on `users`). Patch 004_schema_redesign is expand-only: legacy columns stay for the frozen PHP build until MIG-08.
`scripts/reset-db.sh` applies them locally, and any other database needs them applied **before the API is deployed** until EF migrations replace them.

`python3 backend/tests/schema_check.py` (after `bash scripts/reset-db.sh`, local scratch DB only) checks the patches and the EF mapping against a real MariaDB; CI runs it in the `database` job.

## Run it

```bash
cd backend
dotnet user-secrets --project src/JobHot.Api set "ConnectionStrings:JobHot" "Server=127.0.0.1;Database=jobhot;User ID=jobhot_api;Password=…"
dotnet run --project src/JobHot.Api          # http://127.0.0.1:8082
```

* **Never use the DB root account.** Create a limited user: `GRANT SELECT, INSERT, UPDATE, DELETE ON jobhot.* TO 'jobhot_api'@'127.0.0.1'`.
* `ConnectionStrings:JobHot` has no default; the app refuses to start without it. Env var form: `ConnectionStrings__JobHot`.
* `Database:ServerVersion` (default `10.11.0-mariadb`) — pinned so start-up never needs a live database.
* `DataProtection:KeysPath` — directory that persists the token key ring. **Required outside Development** (and writable): the API refuses to start without it.
* `Security:HashKey` — base64 of ≥ 32 random bytes (`openssl rand -base64 32`), the HMAC key for password-reset codes and tokens. **Required outside Development** (the app refuses to start without it); in Development a throw-away key is generated.
* `Storage:Path` — the directory where uploaded CVs and avatars are written (`Storage__Path`). Development defaults to `App_Data/files` next to the app (git-ignored); **anywhere else the app refuses to start without it**, and it must be a persistent volume, because a default inside a container would lose every upload on the next deploy. The database holds only metadata (`stored_files`); a file's name on disk is 32 random hex characters. Back it up together with the database (DEP-07).
* `Email:Smtp:Host` / `Port` (587) / `EnableSsl` (true) / `User` / `Password` / `FromAddress` / `FromName` / `SiteUrl` — set them with user-secrets or environment variables (`Email__Smtp__Host` …), never in a file. Without a host nothing is sent; in Development the reset code is written to the log instead.
* **Every setting, with how to generate it, per-environment rules and rotation, is in [`docs/configuration.md`](../docs/configuration.md); the committed template is [`.env.example`](../.env.example).** Outside Development the API checks them at start-up and stops with every missing or placeholder value listed (`Infrastructure/StartupConfiguration.cs`, DEP-05). A secret can come from a file: `Security__HashKey_FILE=/run/secrets/hash_key` (any `Section__Key_FILE`).
* `Auth:AccessTokenMinutes` (default 480), `RateLimiting:AuthPermitsPerMinute` (10) / `GeneralPermitsPerMinute` (300) / `SearchPermitsPerMinute` (120) / `OtpPermitsPerHour` (20) / `RegisterPermitsPerHour` (30) / `ContactPermitsPerHour` (5) / `RatingPermitsPerHour` (10),
  `Cors:AllowedOrigins` (only for a UI on another origin; validated at start-up outside Development), `Cors:AllowCredentials`, `Cors:RejectUnlistedOrigins` (default true), and `ForwardedHeaders:Enabled=true` when behind a reverse proxy (otherwise rate limits key on the proxy IP) together with either `ForwardedHeaders:KnownNetworks` / `KnownProxies` / `ForwardLimit` (a proxy with a stable address, such as Caddy) or `ForwardedHeaders:OriginSecret` / `RequireOriginSecret` (the Vercel proxy). See `docs/custom-domain.md` and `docs/vercel-api-proxy.md`.

**First administrator (GO-06):** `dotnet JobHot.Api.dll admin create --email you@example.com [--name "Full Name"]` runs instead of the web server, creates an administrator with a generated password printed once, and exits (0 created, 1 refused, 2 usage, 3 database error). It needs the same configuration as the API. Production databases are built with `node scripts/production-schema.mjs` (no demo users) and checked with `scripts/check-no-test-users.sh`; see [`docs/first-admin.md`](../docs/first-admin.md). Written without a .NET SDK, not yet compiled.

The front end's Vite proxy already points at it (default `JOBHOT_API=http://127.0.0.1:8082`); to run against the old PHP API on 8081 instead:

```bash
JOBHOT_API=http://127.0.0.1:8081 npm run dev
```

Endpoints (public): `GET /api/v1/jobs` (paged: `page`, `pageSize` ≤ 100, filters `keyword workType level location category`),
`GET /api/v1/jobs/{id}`, `GET /api/v1/categories`, `GET /api/v1/stats`, `POST /api/v1/auth/login`, `POST /api/v1/auth/register`,
`GET /api/v1/me`, `GET /health/live`, `GET /health/ready`.
Job seeker (bearer; the account must exist, be active and *currently* be a seeker — checked in the database on every request):
`POST /api/v1/jobs/{id}/applications` (201 / 409), `GET /api/v1/me/applications`, `GET /api/v1/me/saved-jobs`,
`PUT|DELETE /api/v1/me/saved-jobs/{jobId}` (204), `GET /api/v1/me/jobs/{jobId}/state`, `GET|PUT /api/v1/me/profile`.
Employer (bearer; an active employer *now*; everything scoped to the employer's own jobs and applicants — someone else's id is a 404):
`GET|PUT /api/v1/employer/company`; `GET|POST /api/v1/employer/jobs` (paged, `status` filter; new jobs start `pending`),
`GET|PUT|DELETE /api/v1/employer/jobs/{id}` (delete only without applicants), `POST …/jobs/{id}/close`, `POST …/jobs/{id}/reopen` (→ `pending`),
`GET …/jobs/{id}/applications`, `GET /api/v1/employer/applications` (`jobId`, `status`, paged), `PATCH …/applications/{id}` (`{status}`),
`GET …/applications/{id}/cv` (download). Rules and reasons: ADR 0003.
Anonymous forms (own per-IP hourly limits): `POST /api/v1/contact` (202; stored in `contact_messages`), `POST /api/v1/ratings` (201). ADR 0004.
Admin (bearer; an active administrator *now*; administrator accounts can be neither edited nor deleted, nobody can be made an administrator — ADR 0005):
`GET /api/v1/admin/stats`; `GET /api/v1/admin/users` (`search`, `role`, `status`, `page`, `pageSize` ≤ 100), `PATCH|DELETE …/users/{id}`;
`GET /api/v1/admin/jobs` (`search`, `status`, paged), `PATCH|DELETE …/jobs/{id}`, `POST …/jobs/{id}/approve`; `GET|POST /api/v1/admin/categories`, `PUT|DELETE …/categories/{id}`;
read-only inbox and trail: `GET /api/v1/admin/messages` (`search`, paged), `GET …/ratings/summary`, `GET …/ratings` (`rating` 1–5, paged), `GET …/audit-log` (`action`, paged). Every admin write is appended to `admin_audit_log`.
Password reset (anonymous, per-IP auth rate limit): `POST /api/v1/auth/password-reset` (`{email}` → 202, same answer for unknown addresses), `POST …/password-reset/verify` (`{email, otp}` → `{verificationToken}`), `POST …/password-reset/confirm` (`{email, password, verificationToken}` → 204).
Errors are RFC 7807 with a stable `code`. Request bodies are capped at 1 MB; registration allows 4 MB and the profile (inline CV) 16 MB.

## Contract test (PHP vs .NET)

Both back ends must use the same freshly seeded database (`bash scripts/reset-db.sh`); the test registers throw-away users.

```bash
python3 backend/contract/compare_backends.py --php http://127.0.0.1:8081 --dotnet http://127.0.0.1:8082 \
  --user a@email.com --user-password '…' --suspended d@email.com --suspended-password '…' \
  --employer b@email.com --employer-password '…' \
  --rate-limited-dotnet http://127.0.0.1:8083 \   # optional: a 2nd instance with RateLimiting__AuthPermitsPerMinute=3 and RateLimiting__SearchPermitsPerMinute=3
  --mysql-cli "mariadb -uroot jobhot"             # optional: enables the suspended-account / role-change tests (they write to the DB)
```

The seeded accounts share an unknown password (SEC-23): set a known one on three test users first, e.g.
`UPDATE users SET password='<php -r "echo password_hash('x', PASSWORD_BCRYPT);">' WHERE email IN ('a@email.com','b@email.com','d@email.com')`.

## Migration status

Migrated (all 34 actions that are staying): `get-jobs`, `get-job`, `get-categories`, `get-stats`, `login`, `register`; job seeker: `save-job`, `unsave-job`,
`check-job-status`, `get-saved-jobs`, `apply-job`, `get-applied-jobs`, `get-user-profile`, `update-profile`; employer: `get-employer-profile`,
`update-employer-profile`; anonymous forms: `contact`, `submit-rating`; password reset: `forgot-password`, `verify-otp`, `reset-password`;
administration: `approve-job`, `delete-job` and the 11 `admin-*` actions (`admin-get-stats`, `admin-get-users`, `admin-update-user`, `admin-delete-user`,
`admin-get-jobs`, `admin-update-job`, `admin-delete-job`, `admin-get-categories`, `admin-add-category`, `admin-update-category`, `admin-delete-category`).
Plus REST features PHP never had (employer job CRUD, applicants, status changes, CV download, employer summary, paged admin lists). ADR 0005.

Planned to be **dropped** (TODO §9: unused / insecure): `get-users`, `get-employers`, `send-confirm-email`. `get-jobs-by-industry` is not served by the legacy adapter (the front end never called it); its replacement is the native `GET /api/v1/me/recommended-jobs` (seekers only; the seeker's industry first, then the newest, never a job already applied to; `?limit=` 1–20, default 10).
The legacy adapter therefore has no `501` left for an action the front end calls.

## Tests

`dotnet test backend/JobHot.slnx` runs `tests/JobHot.Application.Tests` (xUnit): the admin and password-reset services against in-memory fakes of the repositories; and `tests/JobHot.Api.Tests`: which requests count against which rate limit and that the limits bite (API-04).
The EF Core repositories and the SQL patches are **not** covered yet — that needs the Testcontainers suite below.

Suggested next slices: the xunit + Testcontainers suite (EF repositories, the new endpoint groups) and the first EF migration; a "handled" state for contact messages; audit login / reset events.

### End-to-end harness (no database)

`bash backend/tests/run-e2e.sh` builds `tests/JobHot.Api.Harness` — the real `JobHot.Api` sources plus the real Application services, with the EF
repositories swapped for in-memory ones (`Fakes.cs`) — starts it on port 5099 and drives it over HTTP with `tests/e2e/e2e.py` (routing, authorisation
on every admin route, validation and status codes, server-side paging and filters, audit trail, the legacy `?action=` adapter, the whole password-reset
flow incl. attempt limits, expiry, single use and session revocation). It needs only the .NET SDK and python3, so it also runs where NuGet is blocked.
It does **not** cover `JobHot.Infrastructure` (EF mappings, SQL): that needs MariaDB. `Program.cs` in the harness mirrors the real one — change both together.
The harness is deliberately not part of `JobHot.slnx`.
