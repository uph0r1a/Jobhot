# ADR 0008 — Schema redesign (MIG-03): what changed, what was left, and why

Status: accepted · MIG-03 part 1 (schema, 2026-12-05) and part 2 (file storage, 2026-12-06)

## Context

The .NET API mapped the PHP schema as it was. MIG-03 asks for the schema to be fixed while migrating. `dotnet ef` cannot run in the
sandbox the agents work in (NuGet is blocked, ADR 0002), so the redesign is a **forward-only SQL patch**, `backend/db/004_schema_redesign.sql`,
like 001–003. EF migrations replace the folder once someone can run `dotnet ef migrations add Initial` on a developer machine; the patch is
written so that file can be generated from the model it produces.

## Decisions

1. **Expand now, contract later.** 004 only adds and backfills. No legacy column is dropped or rewritten, so `server/index.php` (localhost only,
   frozen) still starts. The .NET API stops *reading* the legacy company columns of `users`, `jobs.employer_id` and the base64 columns; data written
   through the API after 004 is not visible to PHP. MIG-08 (decommission PHP) drops the dead columns in a contract patch.
2. **Companies are rows.** `employers` (one per employer account today, `user_id` UNIQUE) holds the company profile; `jobs.company_id` is the owner of a
   posting and the ownership check of every employer query (`ExecuteUpdate` statements use an `EXISTS` subquery, not a navigation). `name` is NULL
   until the employer has named the company. Registering an employer creates both rows in one transaction; promoting a user to employer creates the row.
   The per-job company snapshot columns (`company`, `company_website`, …) stay: a posting shows the company as it was when posted.
3. **Salary has numbers.** `salary_min`, `salary_max` (whole units), `salary_currency` (`VND`|`USD`, CHECK), `salary_negotiable`, with `min <= max` as a CHECK.
   The free-text `salary` stays as the display string. Numbers win and generate the text when it was not typed; a typed text alone is read by
   `SalaryText.Parse`, which has exactly the shapes of the SQL backfill (the same table is tested in C# and in `schema_check.py`). Text that is not
   understood leaves the numbers NULL — nothing is guessed.
4. **Enums.** The C# enums already existed; what changed is the storage of `applications.status`: a CHECK-constrained VARCHAR instead of an ENUM, so
   adding a stage is a constraint change, not a table rebuild. It now allows `interview`, `hired`, `withdrawn`. Employers may set the first two; `withdrawn`
   is reserved for the candidate (there is no withdraw endpoint yet). `jobs.status` defaults to `pending` (NEW-44). Role and user status stay MariaDB ENUMs.
5. **Soft delete** on `users` and `jobs` (`deleted_at`). A deleted posting is also closed; its applications and saved rows stay (NEW-31), so the admin
   dialog now says the applications are kept. A deleted user is also `suspended`, cannot sign in, is not listed, and **keeps its e-mail address reserved**
   (the unique key still covers it); freeing the address is the account-deletion feature, not this patch. An employer can still delete a posting only while
   it has no applications (ADR 0003 rule 3).
6. **Duplicate categories merged** by name (not id): `IT & Software`, `Marketing`, `Finance`, `Healthcare` into their Vietnamese rows, repointing
   `jobs.category_id` and `users.industry`. A duplicate whose surviving row is missing is left alone. `Government` has no twin and stays.
7. **UTC.** Every `current_timestamp()` default became `utc_timestamp()` and new rows are written in UTC. **Legacy rows were written in server-local time
   and are not converted**: only the one-off import (MIG-04) knows the zone of its source dump. The API still renders timestamps without a zone (NEW-32 stays open);
   that becomes correct once legacy rows are converted.
8. **Indexes** from BUG-41 plus the keyset list: `idx_jobs_public_list (status, deleted_at, created_at, id)`, `idx_jobs_category_status`, `idx_jobs_company`,
   `idx_users_role`, `idx_applications_job_status`, `idx_otp_tokens_lookup` — `EXPLAIN` on 20,000 rows is part of `schema_check.py`.
9. **Tables created ahead of their flows**: `refresh_tokens` (rotating, hashed, family id for reuse detection) and `email_verifications` (per address, so
   sign-up and e-mail change share it), plus `users.email_verified_at` and `employers.logo_file_id`. **No application code uses them yet**; each flow is its own
   TODO row. (`stored_files` and its links are used since part 2, decision 10.)
   `password_resets` (002), `contact_messages` (001) and `admin_audit_log` (003) already are the hashed single-use reset tokens, the contact messages and the
   audit log MIG-03 names.

## Part 2 — files are files (2026-12-06)

10. **Bytes on disk, metadata in rows.** `IFileStorage` is the port (write / read / delete by key); `LocalDiskFileStorage` is the implementation: a directory
    from `Storage:Path` (required outside Development — the app refuses to start without it, because a default inside a container silently loses every upload on
    redeploy), files fanned out by the first two characters of a key that is exactly 32 lower-case hex characters, written to a temp file and moved into place, a key
    never overwritten, anything that is not a generated key rejected before it touches a path. Object storage later means one more `IFileStorage`.
11. **One door in: `FileStore.Prepare`.** Header gate, size cap, base64 decode, then **the type is whatever the first bytes say**: PDF, legacy Word, DOCX (a zip must
    carry `[Content_Types].xml` and `word/`) for CVs; PNG, JPEG, GIF, WebP for avatars; SVG is refused because it can carry script. The client's declared type and name
    decide nothing; the stored name is a display name only. Nothing is written until the *whole* request is valid; if the database write then fails (or the user is gone)
    the bytes are taken back. An unusable avatar is still ignored rather than rejected — that is what the PHP API did and what the profile form expects.
12. **Links.** `users.cv_file_id` and `avatar_file_id` point at the current file; replacing one inserts a new `stored_files` row and leaves the old row and bytes, because
    an application may still point at them. `applications.cv_file_id` is copied from the user's current CV **when the candidate applies**, so what an employer reviews never
    changes afterwards (NEW-20). The legacy base64 columns are read only for rows with no file yet and are emptied by the next upload; MIG-04 converts them, MIG-08 drops them.
13. **Delivery.** CVs only through the authorised employer download (attachment, sanitised name, type from the bytes). Avatars are public by design at
    `GET /api/v1/avatars/{key}`: the key is 128 random bits, so it cannot be guessed; every upload gets a new key, which is why the response may be cached for a year
    (`immutable`). The blanket `Cache-Control: no-store` of the API headers now applies only when an endpoint set no policy itself. The avatar URL is a relative path, so the
    front end and the API must share an origin — which is the deployment shape (Caddy: one domain, `/api/*` to the API).
14. **Deliberately not done**: nothing deletes unreferenced files (SEC-29); uploads are still base64 in JSON (SEC-12, API-06); avatars are not re-encoded, so EXIF stays
    (SEC-12); no antivirus scan (SEC-12).

## Not done (open, see TODO)

- The refresh-token, e-mail-verification and password-reset-token *flows* beyond what 002 already does.
- Converting old base64 CVs/avatars into files, and legacy timestamps to UTC (MIG-04); the contract patch that drops the legacy columns (MIG-08; done 2026-12-24, `010_contract_drop_legacy_columns.sql`; `users.address` and `users.bio` stay because job seekers use them).
- Running the EF queries and the dependency-injection setup for real (MIG-10).

## How this is verified

`bash scripts/reset-db.sh && python3 backend/tests/schema_check.py` runs against a real MariaDB (CI job `database`): the patch twice (CHECKSUM TABLE),
dirty data (duplicate categories, 29 salary shapes), the constraints, UTC under a +07:00 session, `EXPLAIN` on 20,000 jobs, and every property of every EF
entity against `information_schema`. The file layer is covered by unit tests (sniffer, `FileStore`, profile update with rollback, CV download, avatar service) and
HTTP checks in the e2e harness, and `LocalDiskFileStorage` by tests on a real directory. What it cannot prove is that EF translates the queries: the Infrastructure project was type-checked here against a
hand-written stub, not run (NuGet is blocked). First run on a machine with NuGet: `dotnet test` and the contract tests.

## Update 2026-12-28 (PRAC-22)

Every index, foreign key and check constraint is now declared in `Persistence/SchemaConstraints.cs`; `backend/tests/schema_check.py` (section 8) fails when it and the database differ, so a new patch adds its line there.

Column types, defaults, computed columns and the two legacy columns no entity reads are in `Persistence/SchemaColumns.cs`, applied only when `dotnet ef` builds the model (`EF.IsDesignTime`), so the running application is unchanged; `schema_check.py` section 9 checks them. On a machine with NuGet run `bash scripts/ef-initial.sh`: it adds the `Initial` migration, builds an empty database from it, compares that with the seed plus patches (`scripts/schema-diff.py`) and, only when they match, writes `backend/db/maintenance/ef-baseline.sql` for existing databases. The three legacy tables (`otp_tokens`, `talent_pool`, `schema_migrations`) and the rows the patches insert are not part of the migration.

A runtime `Database.Migrate()` would report pending model changes, because the design-time model has more detail: apply migrations with `dotnet ef` (script or update), not at application start.
