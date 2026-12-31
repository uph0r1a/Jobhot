# First administrator and no test users in production (GO-06)

Production starts with **no accounts at all**. The first administrator is created from the command line with a generated password. `backend/db/seed/jobhot.sql` is a development file: it holds 14 demo users (including `admin@jobhot.vn`) that all share one password hash (SEC-21, SEC-23), plus sample jobs, applications, ratings and talent rows. It is never loaded into production.

Status: the commands compile and were run against in-memory storage. **The EF Core side has not been built or run against MariaDB** (NuGet is unreachable where they were written). Items marked `[verify]` need a real run (see the last section).

## 1. Build the production database from the schema only

> On the Docker Compose stack you do **not** do this by hand: the one-shot `migrate` service builds the schema on an empty database and applies the patches on every deploy (`docs/deploy.md` section 6). The commands below are for a database outside that stack. Create the administrator as in `docs/deploy.md` section 6.2.

```bash
node scripts/production-schema.ts | mariadb -u<admin user> -p          # tables + the 16 reference categories, no demo rows
for patch in backend/db/*.sql; do mariadb -u<admin user> -p jobhot < "$patch"; done   # forward-only patches, in order
```

`production-schema.ts` drops every `INSERT` except the one for `categories` (reference data the admin can edit in the Categories tab; the list has some English duplicates, which is for the owner to tidy). Use a MariaDB account with schema rights for this step, then run the API with a separate account that only has what it needs (DEP-06).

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
- It can be run again for a second administrator (a different address). The address may also be given without `--email`.
- Sign in with the generated password, then change it under "Cài đặt tài khoản". Set up outgoing mail too, so that "Quên mật khẩu" works.
- After the first sign-in the administrator must turn on two-step sign-in (`docs/sign-in.md`) before the admin pages work.

## When an administrator account is lost or taken over (NEW-128)

The admin screen refuses to touch administrators, so these run on the API host, like `create`:

```bash
docker compose exec api dotnet JobHot.Api.dll admin reset-password you@yourdomain.com   # new password, sessions end, two-step sign-in removed, account active
docker compose exec api dotnet JobHot.Api.dll admin suspend old@yourdomain.com          # cannot sign in, sessions end
```

- Both act on administrator accounts only. `suspend` refuses the last active administrator: run `create` for another address first. `reset-password` is also the way to lift a suspension.
- **Taken over:** `create` a new administrator, `suspend` the old one, then check the audit log for what it did. If the intruder changed the account's e-mail address, use the new address.
- **Lost password, phone or recovery codes:** `reset-password`. It removes two-step sign-in (`docs/sign-in.md`), which the administrator must turn on again before the admin pages work, and it reactivates a suspended account. So do not run it for an account you suspended on purpose.
- `create`, `reset-password` and `suspend` each write an audit-log entry, shown in the admin screen as "Dòng lệnh" (no administrator is signed in on a command line). The entry does not say which person at the shell ran it.
- Exit codes: `0` done, `1` refused (nothing changed), `2` wrong usage, `3` the database could not be reached or written, `4` done but **not** in the audit log.

## 3. Check before go-live (and after every restore)

```bash
MARIADB_ARGS="-h <db host> -u<read user> -p…" bash scripts/check-no-test-users.sh
```

It only reads. It fails if any seeded account exists (matched by e-mail **or** by the shared demo password hash, so a renamed demo account is still found) and fails if there is no active administrator. It is the evidence for GO-06: run it against the real production database and keep the output with the go-live notes.

If a database was already created from `backend/db/seed/jobhot.sql` (a staging copy promoted to production, say), rebuild it from section 1 rather than deleting rows: the seeded jobs point at seeded employers, and removing the users orphans the jobs and loses the applications that belong to them.

## What is tested, and what is not

| Part | State |
|---|---|
| `scripts/production-schema.ts` (statement splitter, keep/drop rules, seeded-account finder, check query) | 10 Vitest cases against the real seed file, run by `npm test`; two deliberate breaks made them fail |
| `scripts/check-no-test-users.sh` | `bash -n` only; never run against MariaDB `[verify]` |
| `AdminBootstrapService`, `AdminAccountService`, argument parsing | xUnit cases written and run with a stand-in for xUnit; `dotnet test` not run `[verify]` |
| `admin create`, `reset-password`, `suspend` (`Cli/AdminCommand.cs`) | run by `backend/tests/run-e2e.sh` on in-memory storage (exit codes and refusals) |
| `EfUserRepository.SuspendAdminAsync`, audit rows, the real `Program.cs` wiring | **not built**; `AdminBreakGlassTests` (integration, needs `JOBHOT_TEST_DB`) is written but not run `[verify]` |

To verify: `dotnet build backend/JobHot.slnx`, `dotnet test backend/JobHot.slnx`, then on a scratch database built as in section 1 run `admin create` twice (second time with the same e-mail: exit code 1), sign in through the API with the printed password, and run the check script (it must pass; against `scripts/reset-db.sh`'s seeded scratch database it must fail and list the 14 demo accounts).
