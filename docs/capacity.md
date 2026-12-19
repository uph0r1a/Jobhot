# JobHot — cost and capacity notes (DEP-16)

Written 2026-12-05. It answers three questions for the default hosting shape (Option A in `TODO.md` Appendix B.5: one VPS running Caddy + the .NET API + MariaDB in Docker Compose): what the app needs, how to grow it, and what breaks first.

**How much to trust the numbers.** Nothing here comes from a load test: the .NET stack has not yet been run against a real MariaDB (see the "full-stack verification" rows in `TODO.md`). Every figure is tagged:

- **[measured]**: a command was run and the result is recorded in `SCAN_RESULT.md` (cited by ID).
- **[derived]**: arithmetic on a measured value or on a limit written in the code (the source is named).
- **[estimate]**: an engineering guess. Replace it with a measurement as soon as one exists (recipe in section 7).

No prices are given. They change often and were not checked (the same `[verify]` caveat as the hosting table in B.5); take the real ones when the hosting decision is made (`DEP-17`, `VER-07`).

## 1. What the application is

A read-heavy job board. Anonymous visitors browse and search jobs; a small share register, save, apply or post. There is no real-time traffic, no background batch work except an in-process e-mail queue, and no payments. The load that matters is **(a)** public job-list and search queries against one MariaDB table, **(b)** password hashing on sign-in / sign-up / reset, and **(c)** a few large JSON bodies carrying CVs and avatars.

## 2. Starting size (Option A)

| Resource | Starting point [estimate] | Why |
|---|---|---|
| CPU | 2 vCPU | One core is usually busy with MariaDB, the other with Kestrel and bcrypt bursts (section 3). |
| RAM | 4 GB | MariaDB `innodb_buffer_pool_size` ≈ 1–1.5 GB, API ≈ 0.3–0.5 GB, Caddy < 0.1 GB, OS and page cache the rest. Leave headroom for 16 MB profile bodies (below). |
| Disk | 40–80 GB SSD | Seed data is tiny; the disk is for backups staged before upload, logs, the Docker image layers and the CV/avatar blobs while they still live in the database (SEC-12). |
| Network | any plan with ≥ 1 TB/month | A job-list page is ~tens of KB (section 3). Static assets are fingerprinted and cached. |
| Region | A data centre in Vietnam (`ADR-frontend-host.md`; a server abroad would make hosting a cross-border transfer of personal data) | Latency, not capacity, is what users feel first, and a Vietnamese site is also the closest to the users. |

This is a "one developer, first thousand users" box. At that size the database fits in RAM and the first bottleneck is **missing indexes, not hardware** (section 4).

## 3. What drives each resource

| Resource | Driver | What is known | Source |
|---|---|---|---|
| **DB CPU / latency** | Job list and keyword search. `jobs` has only its primary key and two foreign-key indexes; the keyword is `LIKE '%…%'`. | `EXPLAIN` of the unfiltered list at 200,010 rows: `type: ALL`, `key: NULL`, `rows: 190921`, `Using filesort`. The PHP list took 7.2 s at that size. | [measured] NEW-108, BUG-41 |
| **API CPU** | bcrypt, work factor 12, on every sign-in, sign-up and password change. | One verification took ≈ 0.25 s on PHP 8.3 (a login for an unknown email took 0.00 s). The .NET service also uses work factor 12, so the cost per hash is of the same order. One core therefore does ≈ 4 hashes/s ≈ 240/min. | [measured] NEW-01 (PHP) · [derived] `BCryptPasswordService.WorkFactor = 12` |
| **API CPU, abuse cap** | Per-IP limits in `RateLimiting.cs`. | Defaults: auth (sign-in, sign-up and password reset share this bucket) 10/min, search 120/min, general 300/min; per hour: password reset 20, sign-up 30, contact 5, rating 10 (API-04). The limiter is in-process: the counters live in the API's memory, not in a shared store. | [derived] `backend/README.md`, `RateLimiting.cs` |
| **Response size** | The .NET list is paged (`pageSize` ≤ 100, default 20). | The PHP list returned the whole table: 219.47 MB for 200,010 rows, i.e. ≈ 1.1 KB per job row. A page of 20 is therefore ≈ 22 KB and a page of 100 ≈ 110 KB before compression (the planned Caddyfile enables `encode zstd gzip`, DEP-04). | [derived] from NEW-108 |
| **RAM per request** | Inline CVs and avatars as base64 in JSON. | Body caps: 1 MB default, 4 MB register, 16 MB profile. A 16 MB body is buffered and decoded in memory, so ten concurrent profile saves with a CV can hold ≈ 160 MB or more. | [derived] `Program.cs`, `backend/README.md` |
| **Database size** | `users.cv_data` is `LONGTEXT` and `users.avatar` is `MEDIUMTEXT`; both live in the `users` row. | Worst case at the 5 MB client limit (base64 ≈ 6.7 MB): 1,000 users with a CV ≈ 6.7 GB; 10,000 ≈ 67 GB. That also grows the buffer-pool pressure, the backup, and the restore time. | [derived] SEC-12, BUG-42 |
| **DB connections** | EF Core `AddDbContextPool`; MariaDB's default `max_connections` is 151 (verify on the pinned image). | One API instance does not come close; a second instance plus the `migrate` job still does not. Slow queries holding connections are the real risk, not the pool size. | [derived] `DependencyInjection.cs` |
| **Growth tables** | `password_resets`, `admin_audit_log`, `contact_messages`, `site_ratings` (with raw IPs, SEC-20). | Rows are small, but nothing purges them yet (SEC-15 rest, NEW-101). Harmless for months, unbounded in years. | [derived] SQL patches `001`–`003` |
| **E-mail** | Reset codes, welcome and notification mail go through an in-process queue to SMTP. | The queue is lost on restart, and an SMTP provider's daily send cap is a hard ceiling that no VPS upgrade raises. | [derived] `DependencyInjection.cs` |

## 4. Where the first bottleneck will be

In the order users and operators will hit them:

1. **Database indexes and search (first).** The unfiltered list, `ORDER BY created_at`, `status` filters and `LIKE '%kw%'` are all full scans today. The list slows linearly with the row count (7.2 s at 200 k rows on PHP). Fix with `jobs(status, created_at, id)`, `jobs(category_id, status)`, `applications(user_id)`, `users(role)` (BUG-41) and a normalised `search_text` or FULLTEXT column for Vietnamese search (NEW-106). The cheapest 10× of capacity in the whole project.
2. **Hash bursts on the API CPU.** A spike of sign-ups (an ad campaign, a bot run that gets past the per-IP limit through many addresses) saturates a core at ≈ 4 hashes/s and slows every other request on the same core. Mitigations in order: keep the per-IP limits, add a per-account sign-in limit or back-off (not built: the SEC-06 note says there is no back-off), then more cores.
3. **Blobs in the `users` row.** CV and avatar base64 inflates the table, evicts hot pages from the buffer pool, slows `SELECT *` style reads (BUG-42), and makes dumps and restores grow with the number of CVs. Moving them to file storage behind `IFileStorage` (SEC-12) is the structural fix.
4. **Single-host disk and backup window.** The nightly `mariadb-dump` (DEP-07) competes with the API for I/O and, if the dump is staged locally, for disk. Watch dump duration and free space.
5. **SMTP provider cap and the in-process queue** (see section 3). It matters the day password-reset or notification volume approaches the provider's daily limit.

Not a bottleneck at this scale: Caddy (static files, TLS), Kestrel request handling, the EF pool, the front-end bundle (344–352 kB JS before compression per the work logs).

## 5. Scaling ladder

Do the steps in order; stop when the metric in section 6 is back in range. Each step names what it needs from the code.

| Step | Move | Needs / watch out |
|---|---|---|
| 0 | **Free wins first:** indexes (BUG-41), keyset pagination and a hard page cap everywhere (NEW-108), cache `GET /stats` for ~60 s (NEW-22), MariaDB slow-query log on. | No new hardware. Do this before spending money. |
| 1 | **Bigger VPS (vertical).** More vCPU for bcrypt, more RAM so the working set stays in the buffer pool (raise `innodb_buffer_pool_size` with it). | Simplest, ~minutes of downtime. Works until one box's RAM no longer holds the hot data or the backup window gets too long. |
| 2 | **Move CVs, avatars and logos out of the database** into `IFileStorage` (local volume first, then object storage). | Needs SEC-12 and SEC-28 done first (safe download path), a one-off migration of existing base64 rows, and backups of the file store (DEP-07). Shrinks the DB and every later step. |
| 3 | **Split the database onto its own host** (or managed MariaDB, scarce on some clouds, see B.5), keep the API + Caddy together. | Private network between the two, TLS to the DB if it leaves the host, DB user limited to the app schema, backups move with the DB. |
| 4 | **Second API instance** behind Caddy. | Three things are per-process today and must be shared first: the **rate-limit counters** (move limits to the proxy or a shared store), the **Data Protection key ring** (`DataProtection:KeysPath` on a shared volume, otherwise tokens signed by one instance fail on the other), and the **e-mail queue** (an outbox table, not memory). Set `ForwardedHeaders:Enabled=true` so limits see real client IPs. |
| 5 | **Read scaling:** a MariaDB read replica for list/search, a result cache, or a search engine if `LIKE`/FULLTEXT stops being enough. | Replica lag makes "I just saved/applied" reads stale; route those to the primary. |
| 6 | **CDN in front of static files** (the build is already immutable-cached; DEP-02/DEP-17). | Cheap, mostly a DNS change. Do it earlier if users are far from the region. |

## 6. Signals that tell you to act

Starting thresholds [estimate]; tune them after the first month of real traffic.

| Signal | Look at | Act when | Then |
|---|---|---|---|
| Slow queries | MariaDB slow-query log, `EXPLAIN` of the list query | any list/search query > 1 s, or `type: ALL` on a table > 50 k rows | Step 0 |
| API latency | p95 of `GET /api/v1/jobs` and `POST /auth/login` | list p95 > 500 ms or login p95 > 1.5 s for a day | Step 0, then step 1 |
| CPU | host CPU and the API container | > 70 % for 15 min, repeatedly | Step 1 (or investigate a hash burst) |
| Memory | host available memory, swap | swap in use, or MariaDB buffer-pool hit ratio below ~99 % | Step 1 |
| Disk | free space on the DB volume and the backup staging area | > 70 % used, or the backup takes longer than its window | Step 2, then step 1 |
| Database size | `information_schema` size of `users` | `users` is larger than the RAM given to the buffer pool | Step 2 |
| E-mail | provider dashboard | > 70 % of the daily send cap | Move to a transactional provider plan (DEP-11), add an outbox |
| Errors | 5xx rate, 429 rate, health check | 5xx > 1 % for 10 min | Incident, not capacity |

These need the health and monitoring work (DEP-10) to exist; until then the only signals are `docker stats`, the slow-query log and Caddy's access log.

## 7. How to replace the estimates with measurements

Run on a scratch stack, never on shared data (`AGENTS.md`). Put the commands and results in `SCAN_RESULT.md` and edit the tags above from [estimate] to [measured].

1. `bash scripts/reset-db.sh`, then load 50 k `jobs` rows (the NEW-108 recipe: copy the seed rows with changed ids and `created_at`).
2. `EXPLAIN` the list and keyword queries before and after adding the BUG-41 indexes, and record `rows`, `key` and the wall time.
3. Request `GET /api/v1/jobs?page=1&pageSize=20` and `pageSize=100` with a load tool such as `hey`, `k6` or `wrk` at 10, 50 and 200 concurrent clients; record p50/p95, requests per second, and API/DB CPU.
4. The same for `POST /api/v1/auth/login` with the per-IP limit raised in the scratch instance (`RateLimiting:AuthPermitsPerMinute`); record hashes per second per core.
5. Save a profile with a 5 MB CV ten times concurrently and record peak API memory.
6. Insert 1,000 users with 5 MB CVs and time a `mariadb-dump` and a restore; this gives the real cost of leaving blobs in the database.

## 8. Cost notes

Cost drivers, from certain to optional, with no prices (see the top of this file):

1. **The VPS.** Dominates the bill. Vertical scaling (step 1) is a plan change; the plan size, not the number of users, sets the cost at first.
2. **Off-server backup storage** (DEP-07). Grows with database size, so it grows with CVs while they stay in the DB; retention length multiplies it.
3. **Domain and DNS** (DEP-11): a small fixed yearly cost.
4. **Transactional e-mail**: free tiers exist; the cap is the constraint, see section 6.
5. **Object storage** (after step 2): charges for stored GB and egress; usually cheaper than keeping the same bytes in the database and its backups.
6. **Monitoring and error tracking** (DEP-10): free tiers first.
7. **Front-end hosting** if split off (Option B/C): see the Vercel/Cloudflare/Netlify comparison and its plan-terms warnings in B.5.

Cheapest route to more capacity, in order: indexes and paging (free) → bigger VPS → move blobs out → split the database. Paying for a second API instance comes last because it also needs code changes (step 4).

## 9. Related items

`BUG-41` indexes · `NEW-108` unbounded list · `NEW-106` Vietnamese search · `NEW-22` stats cache · `NEW-101`/`SEC-15` purge · `SEC-12`/`SEC-28`/`BUG-42` blobs · `SEC-06` (no back-off yet) · `DEP-02`/`DEP-07`/`DEP-10`/`DEP-11`/`DEP-17` deployment · `VER-07` host decision.
