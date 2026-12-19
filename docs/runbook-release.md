# Release runbook: smoke test and rollback rehearsal (DEP-14, GO-07)

What exists: `deploy/ops.sh` (deploy, rollback, logs), `scripts/smoke-deploy.sh` (the scripted smoke test), `scripts/retention.sh` (data retention).
What the scripts' tests prove: their own logic against stand-ins (`scripts/test-ops.sh`, `scripts/smoke-deploy.test.sh`; `scripts/test-ops-compose.sh` also drives the real `docker compose` with stand-in services). They do **not** prove that a real stack comes up. That is what the rehearsal below is for, and it needs a staging host, the compose files (`deploy/docker-compose.yml`, DEP-03) and the images built and pushed (DEP-08).

## One-time staging set-up

1. Staging is the production stack plus `deploy/docker-compose.staging.yml` (DEP-15): its own API, database, volumes and secrets (compose project `jobhot-staging`, `deploy/staging.env`), and **fake mail**: the API is forced to a Mailpit container, so nothing is ever sent to a real address. Never production data (VER-05). Give staging its own host: production owns ports 80 and 443.
   - `deploy/staging.env` (mode 600): every value the base file lists as required, with STAGING values, a staging domain in `SITE_ADDRESS` and `Email__Smtp__SiteUrl`, and harmless mail values (`Email__Smtp__Host=mailpit`, `Email__Smtp__User=staging-mail`, any random `Email__Smtp__Password`, `Email__Smtp__FromAddress=no-reply@<staging domain>`). `deploy/ops.sh` refuses a file that shares a secret, connection string or domain with `deploy/prod.env` (use `PROD_ENV_FILE=` if production's file is elsewhere).
   - Read the mail: `ssh -L 8025:127.0.0.1:8025 <staging host>`, then http://127.0.0.1:8025. The inbox keeps the newest 500 messages and is empty after a restart.
2. The **staging-only** smoke account is created by the first deploy (`SMOKE_CREATE=1`, step 3). If you prefer to do it by hand: a real sign-up through `/register`, role job seeker, an address ending in `.invalid`. Its password goes only in the deploy environment.
3. Add to `deploy/staging.env` (or the environment of the person deploying): `SMOKE_EMAIL=smoke@staging.invalid`, `SMOKE_PASSWORD=<a random value>`, `SMOKE_CREATE=1` (the first deploy then signs this account up by itself; it only does that for an address ending in `.invalid`, `.test` or `.localhost`). Nothing else is needed: `SMOKE_URL` defaults to `https://<SITE_ADDRESS>`, and every deploy and rollback runs the smoke test (DEP-14): `/health/ready` inside the API container, then `scripts/smoke-deploy.sh` on the public address. Optional: `SMOKE_BROWSER=1` (needs `npm i playwright` on that machine), `SMOKE_FULL=0` to skip the public checks. Production runs the same checks without the login step: it never gets a smoke account.
4. Build the staging front end with `VITE_OPERATOR_NAME`, `VITE_OPERATOR_ADDRESS`, `VITE_PRIVACY_EMAIL` set. A production build **refuses** to run without them (`scripts/legal-guard.mjs`).
5. Apply `backend/db/006_consent_record.sql` (and any earlier patch) to the staging database **before** deploying the API.
6. Schedule `bash scripts/retention.sh` (weekly), with `MARIADB_ARGS` pointing at a client option file.

## The rehearsal (do it once on staging, then tick GO-07)

| # | Do | Expect |
|---|---|---|
| 1 | `make backup ENV=staging` | A new `backups/*.sql.gz`, verified. |
| 2 | `ENV=staging TAG=<good tag A> bash deploy/ops.sh deploy` | Smoke passes; release history shows `deploy A`. |
| 3 | `ENV=staging TAG=<good tag B> bash deploy/ops.sh deploy` | Smoke passes; history shows `deploy B`. |
| 4 | Build a tag C that is deliberately broken (e.g. the API with a wrong connection string, or a front end without the root element) and deploy it | The smoke test **fails**; the script puts B back by itself; history shows `rollback-auto B`; the site answers again. |
| 5 | `ENV=staging bash deploy/ops.sh rollback` | Goes to A; smoke passes; history shows `rollback A`. |
| 6 | Restore the step-1 backup into a scratch database (`make restore`) | Row counts match; this proves the backup works, because migrations are never undone. |
| 7 | Open `/privacy`, `/terms` and `/register` on staging | Operator details show (no "[chưa được cấu hình]"); the consent box is unticked; registering without ticking is refused; after ticking, the new `users` row has `consent_version` and `consent_at`. |
| 8 | Send a test request to the privacy e-mail address | A person receives it, and the data-request steps in the policy can really be carried out (look up, export, delete a test user). |

Write the date, the tags used and any surprise in the TODO row when you close it.

## Before production

- The breach runbook `docs/runbook-breach.md` has its section 0 filled in and has been walked through once (`NEW-147`).
- A Vietnamese lawyer has read `src/pages/Privacy.tsx` and `Terms.tsx` and the text is final. If the text changes, change `LEGAL_VERSION` in `src/lib/legal.ts` **and** `LegalDocuments.Version` together (a test fails if they differ).
- The operator details are real and the e-mail box is monitored.
- The rehearsal above passed on the same tags that go to production.
