# First administrator and no test users in production (GO-06)

Production starts with **no accounts at all**. The first administrator is created from the command line with a generated password. `backend/db/seed/jobhot.sql` is a development file: it holds 14 demo users (including `admin@jobhot.vn`) that all share one password hash (SEC-21, SEC-23), plus sample jobs, applications, ratings and talent rows. It is never loaded into production.

Status: the files and unit tests are in the repo. **The C# part (`admin create`) has not been compiled or run**, because this environment has no .NET SDK, and nothing was run against MariaDB. Items marked `[verify]` need a real run (see the last section).

## 1. Build the production database from the schema only

> On the Docker Compose stack you do **not** do this by hand: the one-shot `migrate` service builds the schema on an empty database and applies the patches on every deploy (`docs/deploy.md` section 6). The commands below are for a database outside that stack. Create the administrator as in `docs/deploy.md` section 6.2.

```bash
node scripts/production-schema.mjs | mariadb -u<admin user> -p          # tables + the 16 reference categories, no demo rows
for patch in backend/db/*.sql; do mariadb -u<admin user> -p jobhot < "$patch"; done   # forward-only patches, in order
```

`production-schema.mjs` drops every `INSERT` except the one for `categories` (reference data the admin can edit in the Categories tab; the list has some English duplicates, which is for the owner to tidy). Use a MariaDB account with schema rights for this step, then run the API with a separate account that only has what it needs (DEP-06).

## 2. Create the first administrator

Run it where the API runs, with the API's own configuration (connection string, `Security:HashKey`, …):

```bash
docker compose exec api dotnet JobHot.Api.dll admin create --email you@yourdomain.com --name "Your Name"
```

Output (the password is different every time, 24 characters, no look-alike characters):

```
Administrator created: id 1, e-mail you@yourdomain.com
Password (shown once, stored nowhere else): …
```

- Copy the password into a password manager now and clear the terminal scrollback. It is hashed (bcrypt) in the database and printed nowhere else.
- Exit codes: `0` created, `1` refused (invalid e-mail, or the address already exists: an existing account is never changed or promoted), `2` wrong usage, `3` the database could not be reached or written.
- Public sign-up and the admin API cannot create or promote an administrator (ADR 0005), so this command is the only way, and it needs shell access to the API host. Whoever has that access can create administrators; guard it like database access.
- It can be run again for a second administrator (a different address). Resetting a lost password, suspending an administrator and an audit-log entry for these actions are `NEW-128`; **this command does not write the audit log**.

**Set up outgoing mail first.** There is no "change password" screen for a signed-in user (`NEW-139`). Until that exists, the only way to replace the generated password is "Quên mật khẩu", which sends a code by e-mail, and nothing is sent unless `Email:Smtp:*` is configured. Without mail, the generated password stays the password.

## 3. Check before go-live (and after every restore)

```bash
MARIADB_ARGS="-h <db host> -u<read user> -p…" bash scripts/check-no-test-users.sh
```

It only reads. It fails if any seeded account exists (matched by e-mail **or** by the shared demo password hash, so a renamed demo account is still found) and fails if there is no active administrator. It is the evidence for GO-06: run it against the real production database and keep the output with the go-live notes.

If a database was already created from `backend/db/seed/jobhot.sql` (a staging copy promoted to production, say), rebuild it from section 1 rather than deleting rows: the seeded jobs point at seeded employers, and removing the users orphans the jobs and loses the applications that belong to them.

## What is tested, and what is not

| Part | State |
|---|---|
| `scripts/production-schema.mjs` (statement splitter, keep/drop rules, seeded-account finder, check query) | 10 Vitest cases against the real seed file, run by `npm test`; two deliberate breaks made them fail |
| `scripts/check-no-test-users.sh` | `bash -n` only; never run against MariaDB `[verify]` |
| `AdminBootstrapService` (e-mail checks, default name, existing account refused, race, generated password rules) | xUnit cases written (`AdminBootstrapServiceTests`); **not compiled or run** `[verify]` |
| `admin create` wiring (`Cli/AdminCommand.cs`, `Program.cs`, argument parsing) | **not compiled or run**; the argument parser has no test yet `[verify]` |

To verify: `dotnet build backend/JobHot.slnx`, `dotnet test backend/JobHot.slnx`, then on a scratch database built as in section 1 run `admin create` twice (second time with the same e-mail: exit code 1), sign in through the API with the printed password, and run the check script (it must pass; against `scripts/reset-db.sh`'s seeded scratch database it must fail and list the 14 demo accounts).
