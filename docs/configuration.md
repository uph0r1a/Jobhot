# Configuration and secrets

One rule decides everything on this page: **the repository holds the names of the settings, never their values.** [`.env.example`](../.env.example) lists every variable (all commented out, so copying it activates nothing); the real values live only on the server or in the platform's secret store, and each environment has its own.

## What the API needs

Names are environment variables; a double underscore is a nested key (`Email__Smtp__Host` is `Email:Smtp:Host`), a list takes an index (`Cors__AllowedOrigins__0`). The same keys work in `appsettings.*.json`, user-secrets and the command line, but a deployed API should read them from the environment.

| Variable | Required | Secret | Default | Notes |
|---|---|---|---|---|
| `ASPNETCORE_ENVIRONMENT` | yes | no | `Production` | `Development` is the only value that skips the start-up checks below. Use `Staging` for staging. |
| `ASPNETCORE_URLS` | container | no | | `http://+:8080` inside the container. |
| `ConnectionStrings__JobHot` | yes | **yes** | | The application's own database account, never `root` (DEP-06). Needs a password. |
| `Security__HashKey` | yes | **yes** | | Base64 of 32+ random bytes: `openssl rand -base64 32`. Keys the HMAC of password-reset codes and tokens. |
| `DataProtection__KeysPath` | yes | **yes** (the files) | | A directory on a persistent volume, writable by the API's user. In the API image (`backend/Dockerfile`) `/var/lib/jobhot/keys` exists and belongs to the app user: mount a named volume there and set this variable to that path (the image does not set it, so the start-up check still catches a forgotten volume). See "There is no JWT key" below. |
| `Storage__Path` | yes | no (the files hold personal data) | | A directory on a persistent volume for uploaded CVs and avatars (bytes on disk, metadata in `stored_files`). The API refuses to start outside Development without it. In the API image `/var/lib/jobhot/files` exists and belongs to the app user: mount a named volume there and set this variable to that path. Back it up together with the database dump, or a restored database points at files that are not there. |
| `Database__ServerVersion` | no | no | `10.11.0-mariadb` | Pinned so start-up never needs a live database. |
| `Email__Smtp__Host` | yes | no | | A real mail server. Without one the reset code would be written to the log. |
| `Email__Smtp__Port` / `EnableSsl` | no | no | `587` / `true` | |
| `Email__Smtp__User` / `Password` | with a login | `Password` **yes** | | Setting `User` without `Password` is refused. |
| `Email__Smtp__FromAddress` | yes | no | | A dedicated sender on your own domain, with SPF, DKIM and DMARC (`docs/domain-dns-tls-mail.md`). |
| `Email__Smtp__FromName` | no | no | `JobHot` | |
| `Push__PublicKey` | no | no | | NEW-225 web push. All three empty = off. `node scripts/vapid-keys.ts` prints a pair; a wrong pair stops the start. |
| `Push__PrivateKey` | no | yes | | Keep secret. Changing the pair ends every subscription. |
| `Push__Subject` | no | no | | A `mailto:` or `https:` contact the push services can use. |
| `Email__Smtp__SiteUrl` | yes | no | | The public address that e-mail links point to (the app base URL). https only. |
| `Billing__SecretKey` | no | yes | | Stripe secret key. Billing stays off until all three `Billing__*` values are set. |
| `Billing__WebhookSecret` | no | yes | | Signing secret of the Stripe webhook (`/api/v1/billing/webhook`). |
| `Billing__PublicOrigin` | no | no | | Public site address Stripe returns the buyer to. |
| `Auth__AccessTokenMinutes` | no | no | `480` | Lifetime of a sign-in token. |
| `Auth__RequireAdminTwoFactor` | no | no | `true` | FEAT-18. Production refuses `false`. |
| `Auth__External__Google__ClientId` / `ClientSecret` | no | `ClientSecret` **yes** | | Google sign-in; both empty = off. `docs/sign-in.md`. |
| `RateLimiting__AuthPermitsPerMinute` and seven more | no | no | `10`, `300`, `120`, `20`, `30`, `5`, `10`, `30` | `GeneralPermitsPerMinute`, `SearchPermitsPerMinute` (job search/listing), `OtpPermitsPerHour` (password reset: ask, check, set), `RegisterPermitsPerHour`, `ContactPermitsPerHour`, `RatingPermitsPerHour`. Per client address; sign-in, sign-up and the three reset steps also share the per-minute `Auth` bucket. `CandidateMailPermitsPerHour` (e-mails to candidates, FEAT-02). |
| `Cors__AllowedOrigins__N`, `Cors__AllowCredentials`, `Cors__RejectUnlistedOrigins` | only for a UI on another origin | no | empty, `false`, `true` | Exact origins. See `docs/custom-domain.md`. |
| `ForwardedHeaders__Enabled`, `KnownNetworks__N`, `KnownProxies__N`, `ForwardLimit`, `OriginSecret`, `RequireOriginSecret` | behind a proxy | `OriginSecret` **yes** | off | Which proxy to believe for the client address. See `docs/vercel-api-proxy.md`. |
| `ErrorTracking__Dsn` | no | **yes** | empty (off) | The project's DSN from Sentry or GlitchTip (`https://<key>@<host>/<project id>`); a malformed value stops the start, empty switches tracking off. Staging has its own. `ErrorTracking__Release` (set from the deployed tag), `__MaxEventsPerMinute` (`30`), `__MaxClientEventsPerMinute` (`10`) and `RateLimiting__ClientErrorPermitsPerHour` (`60`) are optional. `docs/error-tracking.md`. |
| `OpenApi__Enabled` | no | no | `true` in Development, `false` elsewhere | Serves the OpenAPI 3.0.3 description of `/api/v1` at `/openapi/v1.json` (MIG-02). It lists every route and role, so keep it off in production. A committed copy is `docs/api/v1.openapi.json`. |
| `Logging__LogLevel__Default`, `AllowedHosts` | no | no | `Information`, `*` | |

The compose stack (`deploy/docker-compose.yml`, DEP-03) reads `deploy/<env>.env` for interpolation and gives each service only the variables written in the file (the API never sees `MARIADB_ROOT_PASSWORD`; a `$` in a value must be written `$$`); the list of required names is in its header. The database container takes `MARIADB_ROOT_PASSWORD` and `MARIADB_DATABASE`; the API's account, `MARIADB_USER` and `MARIADB_PASSWORD`, is created by the one-shot `migrate` service (see "The API's database account" below) and must match `ConnectionStrings__JobHot`. The front-end build variables (`VITE_*`, `SITE_URL`, `API_ORIGIN`, ...) are listed in `.env.example` section 4; they are read at build time and never reach the API.

### There is no JWT key

The .NET API does not issue JWTs. It issues ASP.NET bearer tokens that are protected by the **Data Protection key ring** in `DataProtection__KeysPath`; that ring is the signing and encryption material. ASP.NET creates a new key about every 90 days and keeps the old ones, so the directory only grows slowly. Losing it signs every user out; leaking it lets someone mint tokens, so give the volume the same care as a secret and include it in backups. The `JOBHOT_SECRET_KEY_…` constant in `server/index.php` belongs to the legacy PHP build and is not read by the .NET API (SEC-03).

### The API's database account

The API connects as `MARIADB_USER`, never as `root`, and that account holds **`SELECT, INSERT, UPDATE, DELETE` on `jobhot.*` and nothing else** (DEP-06): it cannot create, alter or drop a table, create accounts, grant rights, read files or see any other database.

- **Who sets it.** The `migrate` service (`deploy/migrate/migrate.sh`), as `root`, after the patches and on every deploy, before the API starts: it creates the account if it is missing, sets its password from `MARIADB_PASSWORD`, revokes everything the account had and grants the four rights, then reads the result back from `information_schema` and stops the deploy if it differs. The database image is deliberately **not** given `MARIADB_USER` (it would grant `ALL` on `jobhot`). An account left over from an older deploy is narrowed by the next one.
- **Why four rights are enough.** The API never changes the schema: every statement comes from EF Core queries, with no raw SQL, no `EnsureCreated` and no `Migrate()` at start-up. The schema belongs to `backend/db/*.sql` (later the EF migrations bundle, `MIG-09`), applied by `migrate` as root. `scripts/db-privileges.test.ts` fails the build when backend code gains raw SQL or DDL, or when the grant widens.
- **If the API ever logs a "command denied" error** (MariaDB errors 1044, 1142, 1227, 1370), a new statement needs a right the account lacks. Do not grant `ALL`: add the one right to `migrate.sh` and to `scripts/check-migrate.sh`, with the reason.
- **Other tools.** Backups, the retention job and `admin create` use their own accounts or the API's (the `admin` commands read and write users and sessions and add audit-log rows); `scripts/db-backup.sh` and `scripts/retention.sh` take their account from `MARIADB_ARGS`, never from here.
- **Proof.** `bash scripts/check-migrate.sh` runs the whole step on a real MariaDB and checks what the account can and cannot do (21 checks). `bash scripts/check-api-account.sh` (DEP-06) then runs, as that account on a scratch MariaDB, the statements of registration, profile files, application, password reset and admin changes (32 checks: every table usable, cascades and unique keys work, nothing beyond DML is allowed); the real repositories run as the account in `ApiAccountFlowsTests` (`JOBHOT_TEST_API_DB`, needs the .NET SDK).

## Fail fast

Outside Development the API checks its settings before it builds anything, and stops with **every** problem listed, so one failed start is enough to fix a whole environment file:

```
Unhandled exception. System.InvalidOperationException: The configuration is not usable (2 problems). The API does not start with a missing or placeholder value:
  - Security:HashKey (environment variable Security__HashKey) is not set. Generate one with `openssl rand -base64 32`.
  - Email:Smtp:Host (Email__Smtp__Host) is a placeholder or a reserved documentation name (example.com, *.example, *.invalid). Use the real mail server.
Every setting, how to generate it and where it goes: docs/configuration.md and .env.example. Values are never printed here.
```

What counts as missing: unset, empty, or whitespace. What counts as a placeholder: a value that is wholly `<...>`, `CHANGE_ME` / `replace-me` / `your-password` / `TODO` / `xxxx` as a whole word, an unfilled `${VAR}` or `{{ var }}`, a weak word (`password`, `secret`, `admin`, `root`, `test`, `changeit`, `123456`, `jobhot`), and for hosts and addresses the names reserved for documentation (`example.com`, `*.example`, `*.invalid`). `Security__HashKey` must also decode to 32+ bytes and use more than a handful of distinct byte values, so a filler such as `AAAA…` is refused. `DataProtection__KeysPath` must be a directory the API can create and write to.

Values are never printed, because start-up output ends up in logs. The operator command (`admin create`, `docs/first-admin.md`) needs only the database and the hash key, so those are the only two it checks. Development runs on defaults and a throw-away hash key, as before.

The code is `backend/src/JobHot.Api/Infrastructure/StartupConfiguration.cs`; the scenarios are in `backend/tests/run-e2e.sh` (section 4).

## Getting a secret to the API

Pick one; do not combine them for the same setting (setting both is refused).

1. **An env file with `chmod 600`**, read by the platform (`env_file:` in Compose, `EnvironmentFile=` in systemd). Owned by the deploying user, never in the repository, never in an image:
   ```bash
   install -m 600 /dev/null /etc/jobhot/api.env        # create it empty with the right mode
   $EDITOR /etc/jobhot/api.env
   stat -c '%a %U %n' /etc/jobhot/api.env              # expect: 600 <you> /etc/jobhot/api.env
   ```
2. **Docker / Compose secrets, read from a file.** Mount the secret and name the file: `Security__HashKey_FILE=/run/secrets/hash_key`. This works for any `Section__Key` (`ConnectionStrings__JobHot_FILE`, `Email__Smtp__Password_FILE`, `ForwardedHeaders__OriginSecret_FILE`). The secret then never appears in the container's environment, in `docker inspect` or in a process listing. One trailing newline in the file is dropped; nothing else is trimmed. Only names that contain `__` are treated this way, so the database image's own `MARIADB_PASSWORD_FILE` is left alone.
3. **The platform's secret store** (GitHub Environments for CI/CD, the host's secret manager) feeding the environment of the container.

For a developer machine use `dotnet user-secrets` (Development) and keep the throw-away defaults. `scripts/env-guard.ts` already fails a front-end build whose `VITE_*` variable looks like a secret, because those values ship to the browser.

## One set of values per environment

Development, staging and production each get their own database account and password, hash key, key ring, mail credentials and origin secret. Never copy a production value into staging "to make it work": staging is where people poke at things. Staging uses a fake mail sink (Mailpit), its own database, and `ASPNETCORE_ENVIRONMENT=Staging`, which keeps every check on: `deploy/docker-compose.staging.yml` sets all three (DEP-15), and `deploy/ops.sh` refuses a `staging.env` that reuses a production secret or domain. Nothing may seed accounts with known passwords outside Development (`scripts/check-no-test-users.sh`).

## Rotating a secret

Treat every value that ever appeared in a git commit, an uploaded archive, a chat or a ticket as leaked. **SEC-03:** `server/index.php` contained the PHP build's token secret, a root database login with an empty password and a placeholder mail password, and copies of the archive exist. Do not reuse any of them; generate new values for every environment. The .NET API reads none of those constants.

| Secret | Effect of changing it | Steps |
|---|---|---|
| `ConnectionStrings__JobHot` password | none for users | Put the new password in **both** `MARIADB_PASSWORD` and `ConnectionStrings__JobHot` in the env file and deploy: the `migrate` step sets the account's password from `MARIADB_PASSWORD` before the new API starts, and the restarted API uses the new one (a stack that is not redeployed: `ALTER USER '<MARIADB_USER>'@'%' IDENTIFIED BY '<new>';` as root, update the env file, restart the API, because its connection pool holds the old password). Remove any other account with a known password. |
| `Security__HashKey` | pending password-reset codes and tokens stop working; users ask again | Generate, update, restart. Do it outside a busy hour. |
| `Email__Smtp__Password` | none | Create the new credential at the provider, update, restart, revoke the old one. |
| `ForwardedHeaders__OriginSecret` | the API accepts one value only, so there is a short gap between the API restart and the proxy update (with `RequireOriginSecret=true` requests are refused with 403 in that gap) | Set the new value on the API and on the proxy (`ORIGIN_SECRET` on Vercel) back to back, or switch `RequireOriginSecret` off for the minute. |
| Key ring (`DataProtection__KeysPath`) | everyone is signed out | Normally leave it alone, ASP.NET rotates keys itself. After a suspected leak: stop the API, move the directory away, start the API (it creates a fresh ring), and tell users they must sign in again. |
| `ErrorTracking__Dsn` | none (events pause until the restart) | Create a new key in the tracker project, put the new DSN in the env file, restart, revoke the old key. |
| `MARIADB_ROOT_PASSWORD` | none for the API (it does not use root) | Change inside the database, update the env file. |

After any rotation: restart, check `/health/ready`, sign in once, request a password reset once (it proves the hash key and the mail settings together).

## Before the first start in an environment

- [ ] A filled-in env file or secrets exist on the server only, mode `600`, not in git (`git status` shows nothing new; `git log -p -S'<a value>'` finds nothing).
- [ ] `ConnectionStrings__JobHot` uses the application account, not `root`, and its password matches `MARIADB_PASSWORD`.
- [ ] `DataProtection__KeysPath` is a mounted volume that survives `docker compose down`.
- [ ] `Storage__Path` is a mounted volume that survives `docker compose down`, and it is part of the backup.
- [ ] `Email__Smtp__*` points at the sender you set up SPF, DKIM and DMARC for.
- [ ] `ASPNETCORE_ENVIRONMENT` is `Production` or `Staging`, not `Development`.
- [ ] The first start reaches `/health/ready`; if it refuses, read the list, fix every line, start again.

## How this is kept honest

- `scripts/env-example.test.ts` (Vitest, part of `npm test`) reads the settings classes, the direct configuration reads and `appsettings.json` in `backend/src`, and fails when one of them is missing from `.env.example`, when `.env.example` names a setting the code does not have, when it contains an active (uncommented) assignment, or when a secret's example value is not an obvious placeholder.
- `backend/tests/run-e2e.sh` section 4 starts the API in Production with each kind of bad value and expects a refusal that names the setting, with every problem at once and without printing a value; it also covers the `*_FILE` secrets.

