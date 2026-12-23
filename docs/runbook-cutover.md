# Runbook: rehearse the import on staging, then cut over from the PHP site to the .NET API (MIG-07, MIG-08)

Goal: the day real users move from the PHP site to the .NET API, **nothing the site shows has changed** and there is a way back. The work is in three parts: a rehearsal with
real data on staging (A), the cutover itself (B), and what to do afterwards (C). The data move is scripted: `backend/import/legacy_import.py` (MIG-04). **The PHP build is no longer
in this repository (MIG-08).** The old site keeps running where it is hosted until step B6, and it is the reference you compare against. If you ever need the old code or the
old comparison tools (`shadow_compare.py`, the golden replay, `docker-compose.parallel.yml`), they are in the git tag `pre-mig-08`.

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

## A. The rehearsal on staging (repeat until it is clean; do it at least once with a fresh dump)

**A1. A dump of the old database** (while nothing is writing, or with `--single-transaction`), copied to the staging host into a folder that is **not** inside the repository:

    mysqldump --single-transaction --routines=0 --default-character-set=utf8mb4 jobhot > /opt/jobhot-legacy-dump/jobhot.sql

It holds personal data: mode 600, deleted at A5.

**A2. The new database from the same dump** (`docs/legacy-import.md`): an EMPTY database, then `python3 backend/import/legacy_import.py --dump ... --database ...`, copy the files
it writes to the API's volume, run the migrate service once more. Staging's own database is the target, never production's.

**A3. Compare with the live old site, by hand.** Open the old site and the staging site side by side and check the same things on both: the numbers on the home page
(jobs, companies, candidates), the job list and three job pages (title, company, salary, deadline, category), the categories, and the account pages of one seeker with saved jobs
and applications, one employer and one administrator. Both keep the bcrypt hashes, so the same password signs in on both (ask the person or reset a test account; never type a real
password into a shell). The import report (`docs/legacy-import.md`) lists every row it skipped: each one must be a row you expected. What a difference usually means:

| Different in | Usually | Do |
|---|---|---|
| jobs, job pages | the import changed or lost a job, a salary was parsed differently, a category merge moved a job | fix the importer or the API, then **re-import into a fresh database** (the importer refuses a database that already has data) |
| a job that should be hidden shows up | a visibility bug (SEC-05) | fix the API |
| saved jobs, applications, profile, company | rows missing for real users | the import (user ids, foreign keys) or a mapping; same loop |
| totals | usually one of the above; if the numbers differ by deleted or test accounts, decide and write it down | |

The old site lists jobs that the new one does not show (pending, closed, past their deadline), and a duplicate category merged by the import (BUG-13) is expected. Read each such
difference once: a surprising one is a real difference in disguise.

**A4. Record** the date, the dump's checksum (`sha256sum`) and the counts in the records of `docs/deploy.md` section 14. Two clean rehearsals on two different dumps is the bar for B.

**A5. Close the window** the same day: delete the dump copies.

    shred -u /opt/jobhot-legacy-dump/*.sql 2>/dev/null; rm -rf /opt/jobhot-legacy-dump

## B. The cutover (pick a quiet hour; two people)

| Step | What | Done when |
|---|---|---|
| B0, a day before | announce the window; lower the DNS TTL of the site and API names to 300 s (`docs/domain-dns-tls-mail.md`); take a fresh backup of the OLD database and of the NEW production stack; confirm the rollback tag | all three exist and you can name them |
| B1, T | **freeze the old site**: maintenance page or stop its web server. Keep its database untouched from now on | no request can write to the old database |
| B2 | final dump (A1) with a checksum | `sha256sum` written down |
| B3 | import it into an EMPTY production database (A2), copy the files, run migrate. Create the first administrator if the dump has none (`docs/first-admin.md`), then `bash scripts/check-no-test-users.sh` | the import report shows no skipped row you did not expect |
| B4 | **rehearse on the final data**: repeat A1 to A4 on staging with this same dump, in parallel with B3 | the comparison in A3 shows nothing unexpected |
| B5 | deploy production (`make deploy ENV=prod TAG=...`, `docs/deploy.md` section 7) and run the smoke test; sign in as yourself on the new site by its address, or by `/etc/hosts` before DNS moves | smoke green, the numbers on the home page match the old site |
| B6 | **switch the traffic**: point the DNS record of the site (and the API name, if it has one) at the new host; on Vercel set `API_ORIGIN` of the Production scope to the new API and redeploy (`docs/vercel-api-proxy.md`) | `dig` and a browser from outside agree; the old site is not answering any more |
| B7 | watch for 30 minutes: `docs/monitoring.md` alerts, the API log (`"LogLevel":"Error"`), a real registration, a real password-reset mail, one application from a test seeker, the nightly backup job | nothing red; the first backup of the new database exists |

**Rollback.** Until B6 nothing public has moved: stop, bring the old site back from maintenance, and nothing is lost. After B6, new people may have registered and applied in the new
database, and the old one does not know them: roll back (DNS or `API_ORIGIN` back, old site out of maintenance) only in the first minutes, and export the rows written since B6
(`users`, `applications`, `saved_jobs`, `contact_messages`) before you do, so they can be told or re-entered. After that, fix forward. Do not run both sites writable at once.

## C. Afterwards

- A week of quiet: delete the dump copies (production and staging), keep one encrypted copy of the old database for the retention period decided in `docs/runbook-backup.md`.
- MIG-08 is done: `server/`, the legacy `/index.php` adapter, `backend/contract/` and the parallel compose file are deleted. Keep the old site's database, not its code.
- Put the DNS TTL back.
