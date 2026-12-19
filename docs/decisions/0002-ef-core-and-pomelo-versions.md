# ADR 0002 — EF Core 9.0.x + Pomelo 9.0.0 on .NET 10

Status: accepted (2026-11-30) · revisit when Pomelo publishes an EF Core 10 provider

## Context

The plan (TODO §9) says EF Core with the Pomelo MySQL/MariaDB provider "(confirm versions)". The API targets .NET 10 (LTS).
A provider must match its EF Core major version. Pomelo's repository has tags up to **9.0.0** and its `main` branch still
builds against EF Core 9 (net8.0) — there is no EF Core 10 release of Pomelo to depend on.

## Decision

- `Microsoft.EntityFrameworkCore` **9.0.0** + `Pomelo.EntityFrameworkCore.MySql` **9.0.0** (+ `MySqlConnector` 2.4.0, which Pomelo pins),
  pinned together in `backend/Directory.Packages.props`. The app itself stays on `net10.0`.
- EF Core 9 packages target net8.0 and run on the .NET 10 runtime; this was exercised (API + real MariaDB, 188 contract checks).
- Server version is configured, not auto-detected (`Database:ServerVersion`, default `10.11.0-mariadb`), so start-up never needs a live database.

## Alternatives considered

| Option | Why not |
|---|---|
| EF Core 10 + Pomelo | no compatible Pomelo release exists today |
| EF Core 10 + Oracle's `MySql.EntityFrameworkCore` | different provider/licence, not in the plan, and could not be verified offline |
| EF Core 8 + Pomelo 8.0.3 | older line, same support concern, no benefit |
| Stay on MySqlConnector + SQL | the owner decided EF Core stays in the plan |

## Consequences

- **EF Core 9 is a short-term-support release.** Check Microsoft's current support end date and plan the bump to EF Core 10 as soon as
  Pomelo ships it: change the three versions together, rebuild, rerun `backend/contract/compare_backends.py`.
- Package-graph warnings that EF 9 packages can raise on a net10 app (NU1608, NU1510) are exempted from warnings-as-errors in
  `Directory.Build.props`; compiler and analyzer warnings still fail the build.
- **First `dotnet restore` on a normal machine is unverified:** the sandbox could not reach NuGet, so EF Core 9.0.0, Pomelo 9.0.0 and
  MySqlConnector 2.4.0 were built from their GitHub tags (net8.0) and referenced directly for the checks.
- Migrations: `dotnet ef` (Design package) could not run in the sandbox either, so there is no `Migrations/` folder yet. The context maps the
  existing tables; the first migration belongs to the schema redesign.
