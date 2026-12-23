# Migration audit, 2026-12-23

Target: PHP and JavaScript with React, Vite, Tailwind and MariaDB, moved to .NET and TypeScript with React, Vite, Tailwind and MariaDB.

## Verdict: not complete

| Check | Result |
| --- | --- |
| PHP source, PHPMailer, `.htaccess`, `server/` | None left |
| Front end (`src/`) | TypeScript only |
| JavaScript files | 5 left: 3 in `backend/billing`, 2 copies of `check-evidence.js` in vendored agent skills |
| Inline JavaScript in shell scripts | 1: `scripts/smoke-deploy.sh` (`node -e`) |
| Back end outside .NET and MariaDB | `backend/billing`: Next.js with PostgreSQL |
| Billing screens | Not ported; the React app still calls the Next.js routes (`MIG-12`) |
| Legacy PHP-era database columns | Still present and partly read (`users.cv_data`, `cv_name`, `avatar`); contract patch open (`MIG-08`) |

Open work: `MIG-08`, `MIG-11`, `MIG-12` in [`TODO.md`](../TODO.md). Python and shell tooling is outside the PHP/JavaScript scope.

## What was run

| Command | Result |
| --- | --- |
| `npm ci`, then `npm run typecheck`, `lint`, `format:check`, `build` | All exit 0 |
| `npm run test` | 841 passed, 36 skipped (92 files) |
| `dotnet build -c Release -warnaserror` (SDK 10.0.116): Domain, Application, Api.Harness | 0 warnings, 0 errors |
| `bash backend/tests/run-e2e.sh` | exit 0: 186/186, 25/25, OpenAPI and start-up checks passed |

## What was not run

`JobHot.Infrastructure`, `JobHot.Api` itself and the `dotnet test` projects need NuGet, which was not reachable. No MariaDB test was run. The harness compiles the API files except `Program.cs` and uses in-memory repositories. The matching owner actions stay in [`TEST.md`](../TEST.md).
