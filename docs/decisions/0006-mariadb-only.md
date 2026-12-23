# ADR 0006 — MariaDB is the database, officially

Status: accepted (2026-12-06) · closes NEW-04

## Context

The project was always MariaDB in practice: `backend/db/seed/jobhot.sql` uses `ALTER TABLE … ADD COLUMN IF NOT EXISTS` (MariaDB only; MySQL rejects it),
the backup scripts call `mariadb-dump`, CI and the smoke scripts run the `mariadb` image, and the API pins Pomelo to a MariaDB server version.
Nothing said so, and the legacy PHP code carried one machine's XAMPP socket path (`/opt/lampp/var/mysql/mysql.sock`) in `getDatabaseConnection()`.

## Decisions

1. **MariaDB 10.11 LTS is the only supported database.** MySQL is not supported and is not tested. 10.11 is the version CI, the smoke scripts
   and the default `Database:ServerVersion` use; a newer MariaDB LTS is fine once CI runs it.
2. **The API pins the server flavour:** `Database:ServerVersion` defaults to `10.11.0-mariadb` (`DependencyInjection.cs`, `.env.example`,
   `docs/configuration.md`), so Pomelo generates MariaDB SQL and start-up never needs a live database. A value that does not end in
   `-mariadb` is a mistake.
3. **Schema files are MariaDB SQL, and may use MariaDB features** (`IF NOT EXISTS` on columns and indexes, `RETURNING`, sequences) when they help.
   Every table is `InnoDB` with `utf8mb4`. Forward-only patches live in `backend/db/NNN_name.sql` and are written to be re-runnable.
   EF Core migrations (DEP-06) replace the folder at the schema redesign, still targeting MariaDB.
4. **No machine-specific connection details in code.** The legacy PHP server reads `JOBHOT_DB_HOST`, `JOBHOT_DB_NAME`, `JOBHOT_DB_USER`,
   `JOBHOT_DB_PASS` and `JOBHOT_DB_SOCKET` (all optional; defaults are the old local-development values). XAMPP users set
   `JOBHOT_DB_SOCKET=/opt/lampp/var/mysql/mysql.sock`. The .NET API takes a connection string from configuration only.
5. **`scripts/mariadb-only.test.mjs` keeps this true:** no hard-coded socket path, MariaDB pinned and used by CI, every table InnoDB + utf8mb4.

## Consequences

- A host that only offers MySQL (some shared hosting) cannot run the project without changes to the SQL files and a different Pomelo setting.
- Collation is `utf8mb4_unicode_ci` everywhere (updated 2026-12-06): patches 001-003 were changed from `general_ci`, and `backend/db/005_users_columns_and_collation.sql`
  converts tables that were already created with the old collation.
- BUG-43 is closed: the seed's trailing `ALTER TABLE users ADD COLUMN IF NOT EXISTS …` is gone (the columns are in `CREATE TABLE`); a database made from an older
  seed gets the columns from patch 005. `scripts/reset-db.sh` applies `backend/db/*.sql` in order after the seed; any other database needs the new patch before deploying.
