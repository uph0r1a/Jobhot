# Importing the legacy database (MIG-04)

One-off. It moves the data of the PHP-era MariaDB into the schema the .NET API runs on, once, at cutover (MIG-07/MIG-08; the cutover procedure and the parallel-run comparison are `docs/runbook-cutover.md`). The tool is
`backend/import/legacy_import.py`; `bash scripts/check-import.sh` proves it on a scratch database.

## What it does

| Step | What |
|---|---|
| Preflight | The target database exists and has **no tables**; the offset is valid; the dump holds none of the demo-seed accounts (same list as `scripts/check-no-test-users.sh`). Nothing is dropped or overwritten, ever. |
| Load | The dump is streamed in; its `CREATE DATABASE` and `USE` lines are dropped, so it lands in the database you named. `.sql` or `.sql.gz`. |
| Patches | `backend/db/*.sql` in file-name order (the same ones `deploy/migrate/migrate.sh` applies; it will find them recorded in `schema_migrations` and do nothing twice). They merge duplicate categories (BUG-13), build `employers` from the company columns of `users`, parse salaries and add the file tables. |
| One transaction | Legacy times to UTC; free text to NFC (NEW-124); the password policy; one-time codes deleted; CVs and avatars to files; the marker row `import-001`. All or nothing; the files it wrote are removed if it fails. |
| Verify | Row counts equal the dump's for users, jobs, applications and saved jobs; no orphan rows; every file on disk matches its `stored_files` row by size and SHA-256; every datetime column of the schema is classified (converted, empty, NULL or written by the import). A column added by a later patch makes the check fail until it is classified in `legacy_import.py`. |

## Decisions it makes (and why)

- **Time zone.** Legacy `DATETIME`s are the local time of the machine that wrote them. Only you know that machine, so `--source-utc-offset` is required and has no default. Vietnam is `+07:00` (no daylight saving); the import subtracts the offset. Zero dates (`0000-00-00`) are left alone and counted in the report. `jobs.deadline` is a `DATE`, not an instant, and is not shifted.
- **Passwords.** `--passwords keep` (default) leaves the `$2y$` bcrypt hashes. The API already verifies `$2a/$2b/$2x/$2y` and rewrites a cost below 12 after a successful login (`BCryptPasswordService`, NEW-09), so no custom hasher is needed. A value that is not bcrypt becomes `!password-reset-required`, which can never verify. `--passwords reset` does that for **every** account: use it if the old database may have leaked (SEC-02/03 say the PHP credentials were exposed). Either way users can use "forgot password".
- **Files.** `users.cv_data` and `users.avatar` data URLs go through the same rules as an upload (`FileStore.Prepare`): the header, the size cap, base64, and the magic bytes, not the declared type. A good one becomes `<files-dir>/<first 2 of key>/<32-hex key>` (mode 0640) plus a `stored_files` row and `users.cv_file_id` / `avatar_file_id`. Each application gets the candidate's CV as its snapshot, as a new application would. A blob that fails is **skipped and listed** (user id and reason only); nothing about it is changed.
- **Legacy columns are dropped** by `backend/db/010_contract_drop_legacy_columns.sql` (MIG-08), which the import applies last, after the files are written. If any blob was skipped, the patch is left out (see below). The old database and its dump are not touched: they are the way back.
- **One-time codes** (`otp_tokens`) are deleted: they expire in minutes and a sign-in at cutover needs a fresh one.

## Running it

```bash
# 0. a copy of the old database, taken while it is not being written to
mysqldump --single-transaction --default-character-set=utf8mb4 jobhot | gzip > legacy.sql.gz
# 1. a NEW empty database. Rehearse on a scratch server first, with the real dump, and read the report.
mariadb -uroot -e "CREATE DATABASE jobhot CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
# 2. the import (the password, if any, goes in MYSQL_PWD, never on the command line)
python3 backend/import/legacy_import.py --dump legacy.sql.gz --database jobhot --files-dir /var/lib/jobhot/files \
    --source-utc-offset +07:00 --passwords keep --report import-report.json --mysql-cli "mariadb -h db -uroot"
# 3. the files must belong to the API's user, and the migrate service runs once more (nothing to do; it records the rest)
chown -R <api uid>:<api gid> /var/lib/jobhot/files
```

Exit codes: 0 done and verified; 1 refused before changing anything, or a step failed; 2 the verification found a difference (the report says which). A failed run is
cleared by dropping the target database and the files directory it was given, then starting again. Read the report: skipped blobs, shared hashes
(one group means several accounts share one password hash: the demo seed does; a real database should not), zero dates, how many values changed to NFC.
The report holds counts only, no e-mail, hash or file content.

## Blobs that could not be converted

The report lists them (user id and reason). Patch 010 refuses to run while they exist, so the next deploy stops at the migrate step. For each one, either get a good file from the old database and have the person upload it again later, or decide to lose it. Then, on the **new** database only:

```sql
UPDATE users SET cv_data = NULL WHERE cv_file_id IS NULL;      -- discards the unconverted CVs
UPDATE users SET avatar = NULL WHERE avatar_file_id IS NULL;   -- discards the unconverted pictures
```

The next deploy (or `mariadb jobhot < backend/db/010_contract_drop_legacy_columns.sql`) then drops the columns.

## What is not covered here

The tool was run on MariaDB 10.11 against the demo seed and a fixture, not against the production dump (the owner has it). The .NET side was not run against an imported
database here (no NuGet): after a rehearsal import, start the API on it and sign in with an imported account (`TEST.md`, `MIG-04`).
