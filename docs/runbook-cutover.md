# Runbook: run both back ends in parallel on staging, compare, cut over (MIG-07)

Goal: the day real users move from the PHP site to the .NET API, **nothing the site shows has changed** and there is a way back. The work is in three parts: a rehearsal with
real data on staging (A), the cutover itself (B), and what to do afterwards (C). Everything that can be scripted is: `backend/import/legacy_import.py` (MIG-04, the data),
`deploy/docker-compose.parallel.yml` (the PHP half, staging only) and `backend/contract/shadow_compare.py` (the read-only comparison). None of it has run against real
data yet; the first rehearsal is part of this runbook.

For a developer who only wants to try the front end against a staging API: `VITE_API_URL=https://staging.jobhot.example npm run dev` (`.env.example`, section 4). The dev server
refuses a production origin.

## Before you start (all of these, no exceptions)

| Needed | Where it is written |
|---|---|
| Staging is up with the same images as production would get, and its smoke test passes | `docs/deploy.md` section 12, `docs/runbook-release.md` (GO-07) |
| A restore of the production backup has been rehearsed | `docs/runbook-backup.md` (GO-04) |
| The import has been rehearsed on a scratch server with a real dump and `bash scripts/check-import.sh` | `docs/legacy-import.md` (MIG-04) |
| The P0 security rows are closed, so the .NET side is safe to open | `TODO.md` / `COMPLETE.md` (GO-01) |
| The old site's host lets you stop writes (maintenance page, read-only, or stopping the web server) and keeps its database | your PHP host |
| Production env file, images and a rollback tag exist | `docs/deploy.md` sections 4 to 8 |

## A. The parallel run on staging (repeat until it is clean; do it at least once with a fresh dump)

**A1. A dump of the old database** (while nothing is writing, or with `--single-transaction`), copied to the staging host into a folder that is **not** inside the repository:

    mysqldump --single-transaction --routines=0 --default-character-set=utf8mb4 jobhot > /opt/jobhot-legacy-dump/jobhot.sql

It holds personal data: mode 600, deleted at A6.

**A2. The new database from the same dump** (`docs/legacy-import.md`): an EMPTY database, then `python3 backend/import/legacy_import.py --dump ... --database ...`, copy the files
it writes to the API's volume, run the migrate service once more. Staging's own database is the target, never production's.

**A3. Start the PHP half**, from the repository on the staging host. `LEGACY_DUMP_DIR` is the folder from A1:

    export LEGACY_DB_ROOT_PASSWORD=$(openssl rand -hex 24) LEGACY_DB_PASSWORD=$(openssl rand -hex 24) LEGACY_DUMP_DIR=/opt/jobhot-legacy-dump
    docker compose -p jobhot-staging --env-file deploy/staging.env \
      -f deploy/docker-compose.yml -f deploy/docker-compose.staging.yml -f deploy/docker-compose.parallel.yml \
      up -d --build legacy-db php-legacy
    curl -s 'http://127.0.0.1:8081/index.php?action=get-stats'     # numbers from the dump

`legacy-db` loads the dump on its first start (a few minutes for a big one; the healthcheck waits for it) and then runs with `--read-only=1`. PHP is reachable on the staging host's
loopback only (`ssh -L 8081:127.0.0.1:8081 <staging host>` from a workstation).

**A4. Compare.** Pick a seeker who has saved jobs, applications and a profile, an employer and an administrator. Both back ends keep the bcrypt hashes, so one password works on both
(ask the person, or reset a test account; never use the real owner's password in a shell history: it is read from the environment):

    SHADOW_SEEKER_PASSWORD=... SHADOW_EMPLOYER_PASSWORD=... SHADOW_ADMIN_PASSWORD=... \
    python3 backend/contract/shadow_compare.py --php http://127.0.0.1:8081 --dotnet https://<staging site> \
      --seeker <email> --employer <email> --admin <email> --report /tmp/shadow-$(date +%F).json

The tool never writes (it refuses to send anything but GET and the two sign-ins). Exit 0 = nothing DIFFERENT, 1 = something is, 2 = a back end or an account could not be reached.
`--verbose` also prints the notes. What each area means and what to do:

| DIFFERENT in | Usually | Do |
|---|---|---|
| `jobs`, `job-detail` | the import changed or lost a job, a salary was parsed differently, a category merge moved a job | read the line (it names the field and both values); fix the importer or the API, then **re-import into a fresh database** (the importer refuses a non-empty one) and compare again |
| `job-hidden` | a job that should be hidden answers 200 in .NET | a visibility bug (SEC-05): fix the API |
| `saved-jobs`, `applications`, `profile`, `company` | rows missing for real users | the import (user ids, foreign keys) or a mapping; same loop |
| `stats`, `admin-stats`, `admin-users` | totals that do not add up | usually one of the above; if the numbers differ by the deleted or test accounts, decide and write it down |

`note` lines never fail the run. They are the harmless kinds: PHP lists jobs that .NET does not show (pending, closed, past their deadline), a duplicate category merged by the
import (BUG-13), a category count that PHP computes over every active job. Read them once: a surprising note is a DIFFERENT in disguise.

**A5. Record** the date, the dump's checksum (`sha256sum`), the exit code and the counts in the records of `docs/deploy.md` section 14, and keep the JSON report outside git.
Two clean runs on two different dumps is the bar for B.

**A6. Close the window** the same day: the PHP site has known holes (SEC-01, SEC-02) and must not stay up.

    docker compose -p jobhot-staging --env-file deploy/staging.env -f deploy/docker-compose.yml -f deploy/docker-compose.staging.yml -f deploy/docker-compose.parallel.yml rm -sfv legacy-db php-legacy
    docker volume rm jobhot-staging_legacy-db-data
    shred -u /opt/jobhot-legacy-dump/*.sql 2>/dev/null; rm -rf /opt/jobhot-legacy-dump

## B. The cutover (pick a quiet hour; two people)

| Step | What | Done when |
|---|---|---|
| B0, a day before | announce the window; lower the DNS TTL of the site and API names to 300 s (`docs/domain-dns-tls-mail.md`); take a fresh backup of the OLD database and of the NEW production stack; confirm the rollback tag | all three exist and you can name them |
| B1, T | **freeze the old site**: maintenance page or stop its web server. Keep its database untouched from now on | no request can write to the old database |
| B2 | final dump (A1) with a checksum | `sha256sum` written down |
| B3 | import it into an EMPTY production database (A2), copy the files, run migrate. Create the first administrator if the dump has none (`docs/first-admin.md`), then `bash scripts/check-no-test-users.sh` | the import report shows no skipped row you did not expect |
| B4 | **rehearse on the final data**: repeat A1 to A5 on staging with this same dump, in parallel with B3 | `shadow_compare.py` exits 0 |
| B5 | deploy production (`make deploy ENV=prod TAG=...`, `docs/deploy.md` section 7) and run the smoke test; sign in as yourself on the new site by its address, or by `/etc/hosts` before DNS moves | smoke green, the numbers on the home page match the old site |
| B6 | **switch the traffic**: point the DNS record of the site (and the API name, if it has one) at the new host; on Vercel set `API_ORIGIN` of the Production scope to the new API and redeploy (`docs/vercel-api-proxy.md`) | `dig` and a browser from outside agree; the old site is not answering any more |
| B7 | watch for 30 minutes: `docs/monitoring.md` alerts, the API log (`"LogLevel":"Error"`), a real registration, a real password-reset mail, one application from a test seeker, the nightly backup job | nothing red; the first backup of the new database exists |

**Rollback.** Until B6 nothing public has moved: stop, bring the old site back from maintenance, and nothing is lost. After B6, new people may have registered and applied in the new
database, and the old one does not know them: roll back (DNS or `API_ORIGIN` back, old site out of maintenance) only in the first minutes, and export the rows written since B6
(`users`, `applications`, `saved_jobs`, `contact_messages`) before you do, so they can be told or re-entered. After that, fix forward. Do not run both sites writable at once.

## C. Afterwards

- A week of quiet: delete the dump copies (production and staging), keep one encrypted copy of the old database for the retention period decided in `docs/runbook-backup.md`.
- MIG-08: delete `server/`, the legacy adapter (`/index.php`), `backend/contract/` and `deploy/docker-compose.parallel.yml`; `scripts/check-golden.sh` and this tool go with them.
- Put the DNS TTL back.
