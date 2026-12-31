# JobHot — SCAN_RESULT

Everything the audit passes produced that is **not** a work item: scan scope, method notes, measurements, corrections, "verified correct", "checked and disproved", the security-review audit table and reproduction commands. Moved out of `TODO.md` on 2026-12-05.

- Each finding from a scan pass is now a row in [`TODO.md`](TODO.md) (open) or [`COMPLETE.md`](COMPLETE.md) (done), keyed by its ID. Under every pass below, **Tracked findings** says where each ID lives now.
- Section numbers in the text (§5, §9, …) use the old TODO numbering; the map is in `TODO.md` → Legacy section map.
- Numbers here are historical measurements from the date of each pass; do not treat them as the current state (see `AGENTS.md` for current commands and baselines).

---

# 1. Pass history (header notes of the old TODO)

> **Last re-scan:** 2026-11-28 against the current `jobhot.7z` (React 18 + Vite 6 + Tailwind 4 front end, single-file PHP back end, MariaDB-compatible schema).

> **Fifth pass (same day):** the archive is unchanged since the previous scan (all counts below match; **no open item has been fixed**). This pass finished reading `Dashboard.jsx`, `Employer.jsx`, `Register`, `Header`, `Contact`, the routing guards and the SQL schema, corrected three earlier statements, and added **NEW-42 … NEW-57** (§3e).

> **Sixth pass (same day):** archive still unchanged (same line counts, same 12 `npm audit` findings, no open item fixed). Re-read `routes/*`, `Header`, `Landing`, `Footer`, `Login`, `index.html`, `index.css`, `public/*` and the `JobDetail` effects, and added **NEW-58 … NEW-66** (§3f). One suspected bug ("password-toggle buttons submit the form") was checked and **disproved** — see §3f-B. A redesign direction ("Ember") with tokens and reference frames now exists: §10b and `docs/design/`.

> **Seventh pass (same day):** new archive `jobhot_1.7z` — application code is unchanged, but it now contains `TODO.md` (this file, incl. §A skills and MariaDB), `docs/design/` (Ember pack) and no agent files. **Added:** `AGENTS.md`, `CLAUDE.md`, `scripts/check-agent-skills.sh` (agents now auto-load the rules and a script checks the skills are installed). **Reviewed the Ember design** by rendering all six frames: tokens did not compile (fixed), several visual defects fixed in the frames, Vietnamese rendering of Fraunces verified — see §3g, §10b and `docs/design/direction.md` §13.

> **Eighth pass (same day):** new archive `jobhot-update.zip` contains **only planning, agent and design files** (`TODO.md`, `AGENTS.md`, `CLAUDE.md`, `scripts/check-agent-skills.sh`, `docs/design/`) — **no `src/` or `server/`**, so the application code could not be re-read; 12 spot-checks against the last code archive all still match. This pass audited the agent setup and the Ember pack, verified `tokens.css` and every contrast claim by running them, resolved the unverified `frontend-design` install command, and added **NEW-81 … NEW-90** (§3h).

> **Ninth pass (same day):** no new upload (the last zip had no application code), so this pass ran the **last code archive through tools** instead of re-reading it: ESLint (react + react-hooks + jsx-a11y + `button-has-type`), a baseline `vite build`, `npm audit`, asset inspection, and a read of `UserProfileModal` and the OTP page. Added **NEW-91 … NEW-96** (§3i). The code I have is unchanged; **no open item has been fixed in it**.

> **Tenth pass (same day):** new archive `jobhot-update.zip` — application code (`src/`, `server/`) is unchanged from the archive the 9th pass tested; `AGENTS.md`/`CLAUDE.md`/`scripts/check-agent-skills.sh`/`docs/design/` are unchanged from the 7th/8th pass. This pass **actually ran the project** instead of reading or re-running static tools on it: installed PHP 8.3 + MariaDB 10.11, imported `jobhot.sql`, started the PHP API and queried it live, forged an unsigned admin JWT against it, installed the project's npm deps, added the missing `vite.config.js` and built, installed ESLint with the project's own stack and ran it. Confirmed SEC-01, NEW-42 and NEW-43 live; found a previously-missed **seed-data bug** (NEW-97) and a **charset bug in `jobhot.sql` itself** (NEW-98); corrected the unverified ESLint count (NEW-95) with a real run. Added **NEW-97 … NEW-105** (§3j) and reviewed `AGENTS.md`/`CLAUDE.md` for gaps (§A.5, new; §3j-B).

> **Eleventh pass (same day):** new archive `jobhot_1.7z` contains **no application code** (only `TODO.md`, `AGENTS.md`, `CLAUDE.md`, `scripts/`, `docs/design/`), so this pass **ran the last code archive again** — MariaDB 10.11 + PHP 8.3 + Vite — and probed behaviours nobody had measured: Vietnamese search, list size at scale, expired jobs, registration/profile edge cases, the dev wiring in `AGENTS.md`, dependency drift, and whether `tokens.css` compiles on the project's pinned Tailwind. Result: **NEW-106 … NEW-116** (§3k), a correction to **NEW-97** (the seed defect is in the *middle* of the rows, not the end), live reproductions of **SEC-05** and **BUG-18**, and additions to `AGENTS.md`/`CLAUDE.md`. Application code is unchanged; **no open item has been fixed.**

> **Twelfth pass (same day):** new archive `jobhot-project.zip` (+ standalone `TODO.md`, identical to the zipped one). Application code is **byte-identical** to the last code archive; new since then: `scripts/dev-up.sh`, `fix-seed.py`, `vite.dev.config.js` and the grown agent docs. This pass **installed PHP + MariaDB in the sandbox and probed the running API (~60 requests)** — see §3l: admin writes report success for missing ids and protected admins (NEW-117/118), category errors misreported (NEW-119), trivial passwords accepted (NEW-120), more empty-body 500s (NEW-121), un-cleaned timers (NEW-122), loose id parsing (NEW-123) and **NFC/NFD Vietnamese text breaking search and storage (NEW-124)**; plus features (NEW-125–128), QoL (NEW-129) and practices (NEW-130–132). Added `scripts/bootstrap-container.sh`, `scripts/reset-db.sh`, `scripts/probe_api.py`; `AGENTS.md`/`CLAUDE.md` updated.

---

# 2. Scan scope and caveats (old §0)


**What was done in the 2026-11-28 re-scan**
- Re-extracted the archive and **re-verified the headline findings against the code**: unsigned-JWT acceptance (index.php:65-78, 102-119), committed secrets (index.php:15-27), unfiltered `get-jobs`/`get-job`, role-less employer endpoints, unchecked `apply-job`, the missing `vite.config.js` (git-ignored), the CRA-leftover `.gitignore`, duplicated `API` constants, fake employer CRUD, and the SQL schema.
- Re-counted code metrics (table below) and added the `[new]` findings in §3b.
- **Second pass (same day):** read the whole of `server/index.php` (all 856 lines), the schema/foreign keys, route guards, and the logic parts of `Header`, `Login`, `Register` (role step), `Contact` (submit), `Employer` (data flow) and `Dashboard` (API layer). Result: findings NEW-11 … NEW-30 in §3c, and one correction to SEC-14.
- **Third pass (same day), driven by the new `security-review` skill:** re-checked the code against its checklist (§2b), ran `npm audit` against the lockfile, tested the seeded password hash against a short common-password list, grepped for string-built SQL, HTML sinks, redirects and console logging, and researched deployment options (§12). Result: SEC-23 … SEC-28 and §12.
- **Fourth pass (same day):** read in full `JobCard`, `Hero`, `Sidebar`, `JobList`, `SavedJobsModal`, `AppliedJobsModal`, `LoginModal`, the data/apply logic of `JobDetail`, the OTP flow of `ForgotPassword`, `index.css`, `Footer`, and link/contact data in `Landing`/`About`/`Contact`. Result: NEW-31 … NEW-41 (§3d) and the front-end hosting comparison in §12.6. `Dashboard.jsx` and `Employer.jsx` still only partly reviewed.
- **Eighth pass (same day):** the new zip has no application source, so this pass reviewed what it does contain: `AGENTS.md`, `CLAUDE.md`, `check-agent-skills.sh`, the six Ember frames, `tokens.css`, `direction.md`, and `TODO.md`'s own integrity (177 unique IDs, no duplicates, no dangling references). Result: NEW-81 … NEW-90 (§3h). **Whether the app code has changed since the last archive is unknown.**
- **Ninth pass (same day):** tool-based scan of the last code archive (ESLint, baseline build, `npm audit`, asset sizes) plus `UserProfileModal` and `ForgotPassword`. Result: NEW-91 … NEW-96 (§3i). `npm audit` still reports the same 12 findings (1 low, 1 moderate, 10 high).
- **Tenth pass (same day):** ran the app for real (PHP server + MariaDB) instead of reading/linting it. `npm audit`: **still 12 findings, unchanged.** `vite build`: **confirmed** 3.05 s, `index-*.js` 395.70 kB (115.46 kB gzip), `index-*.css` 41.84 kB, `Logo-*.png` 342.02 kB — matches the 9th pass exactly. ESLint: installed `eslint@9` + the same four plugins named in §A and ran it for real — **327 problems** with `react/recommended`'s `prop-types` rule on, **144** with it off (this project has no PropTypes anywhere, so off is the fair comparison); the earlier unverified "138" was close but is now superseded by this measured number (breakdown in §3j). `favicon.ico`/`Logo.png`: confirmed **byte-for-byte identical** (`md5sum` match, NEW-93). The seed import **only produces 10/14/16 rows** for `users`/`categories` — `jobs`, `applications`, `saved_jobs`, `talent_pool` all import as **0 rows** on a stock MariaDB/Ubuntu setup (NEW-97, NEW-98 — new, not previously found).
- **Eleventh pass (same day):** re-ran the stack and measured instead of re-reading (§3k): `get-jobs` at 200 k rows = 219 MB / 7.2 s; `đ` search gap across 5 collations; seed deadlines all in the past; register/profile mass-assignment and size edge cases; Vite dev proxy verified end to end; `npm outdated`; `tokens.css` on Tailwind 4.2.2.
- Skill pages for §A were fetched; only `dotnet-patterns`, `agent-architecture-audit` and `security-review` were read (partly), the rest are referenced by name/URL.
- **Fifth pass (same day):** re-read all 856 lines of `server/index.php` and the schema; read `Dashboard.jsx` (all tabs, auth/toast shell) and the data flow, job form, candidate list, CV modal and company tab of `Employer.jsx`; read `Register` (steps + submit), `Header`, `Contact` (submit/rating), the three route files, `public/*`, `.htaccess`; re-ran `npm audit --package-lock-only` and a set of targeted greps. **Result:** the headline findings are all still present, three earlier statements needed correcting (§3e-A), and NEW-42 … NEW-57 were added (§3e-B).

**Still not done**
- The app was **not run** (no `vite.config`, no database), so behaviour is inferred from code. Items tagged `[verify]` need a quick manual check.
- Read in full: `server/index.php`, `server/jobhot.sql` (schema, FKs, seed structure), routing/guards, `Login`, `ForgotPassword` flow, `JobCard`, `JobList`, `Hero`, `Sidebar` (filter logic), `UserProfileModal` (save flow), `JobDetail` (data + apply/save). Only partly reviewed (logic parts and targeted searches): `Dashboard.jsx`, `Employer.jsx`, `Register.jsx`, `Header`, `Contact`, modals. Not reviewed beyond a glance: `Landing`, `About`, `Footer`, visual/CSS details.

- **After the fifth pass** `Dashboard.jsx`, `Register`, `Header` and the logic of `Employer.jsx` count as read. Still only skimmed: the markup of the employer job form and talent tab, `Landing`/`About` copy, visual/CSS details. The app has **still not been run**.

**Current snapshot**

| Metric | Value |
|---|---|
| **Re-check (5th pass)** | Identical to the previous scan: `index.php` 856 lines, `Employer.jsx` 861, `Dashboard.jsx` 641, `npm audit` = 12 findings (10 high), 45 `localStorage` refs, 19 `console.*`, 1 `aria-`/`role=`, 13 `const API`. **Nothing from §1–§3d has been fixed yet.** |
| Total source (excl. PHPMailer) | ~6,400 lines · 49 files in archive |
| Front end | 25 `.jsx` (10 pages, 10 Home components, 3 route files, `App`, `main`) — **no TypeScript, no tests, no linter, no CI, no README** |
| Largest files | `Employer.jsx` 861 · `Dashboard.jsx` 641 · `ForgotPassword.jsx` 461 · `Register.jsx` 434 · `JobDetail.jsx` 410 |
| Back end | `server/index.php` 856 lines, **38** `?action=` endpoints in one `if` chain, POST-only check only applies from line 419 on |
| Database | 8 tables (`users`, `otp_tokens`, `categories`, `jobs`, `applications`, `saved_jobs`, `site_ratings`, `talent_pool`); `talent_pool` unused by the API |
| `const API = '/server/index.php'` | declared in **13** files (BUG-05) |
| `localStorage` references | 45 · `console.*` calls: 19 · `alert()`: 2 (Register) · `aria-*`/`role=`: **1** in the whole codebase |
| Inline `style={{…}}` | `Employer.jsx` 175 · `Dashboard.jsx` 143 (rest of app uses Tailwind) |
| HTTP clients | `axios` in Login/Register/ForgotPassword; raw `fetch` everywhere else |

---

---

# 3. `security-review` checklist audit (old §2b, state on 2026-11-28)

Each area of the `security-review` skill checked against the PHP code. **FAIL** = must be fixed before public deployment. Tracked items are in `TODO.md` → Security flaws (and `COMPLETE.md`).

| Checklist area | Status | Evidence | Tracked as |
|---|---|---|---|
| Secrets management | **FAIL** | JWT secret and DB credentials in `index.php:15-27` (the SMTP password there is a placeholder, SEC-03); archive has no `.git`, so history could not be checked | SEC-03, SEC-26, NEW-07 |
| Input validation | **FAIL** | Only presence/`filter_var` checks; no length/type/enum validation; arrays accepted in admin updates | NEW-14, SEC-19 |
| SQL injection | **PASS (with caveats)** | Every query uses prepared statements; the dynamic `UPDATE … SET` and `WHERE` fragments are built from hard-coded column whitelists or constant strings. Caveats: `LIKE` wildcards (`%`, `_`) in search aren't escaped; column-name whitelists must not be loosened | BUG-41 |
| Authentication | **FAIL** | Token signature never verified; no `exp` check; reset token forgeable and replayable; no lockout | SEC-01, SEC-02, SEC-06, SEC-09, NEW-12 |
| Authorisation | **FAIL** | Role read from the unsigned token; employer endpoints open to every user; no ownership checks (they don't exist yet) | SEC-01, SEC-08 |
| XSS | **Mostly PASS** | No `dangerouslySetInnerHTML`/`innerHTML`/`eval` anywhere in `src/`; React escapes output; email HTML escapes the name. Gaps: `javascript:` in company `website` links, unvalidated avatar/logo values, no CSP | SEC-11, SEC-12, SEC-18 |
| CSRF | **N/A today** | Token travels in an `Authorization` header, not a cookie. **Becomes mandatory** the moment tokens move to httpOnly cookies (SEC-10) — add anti-forgery + SameSite then | SEC-10 |
| Rate limiting | **FAIL** | None on login, OTP, register, contact, rating, search | SEC-06 |
| Sensitive data exposure | **FAIL** | PII inside the JWT; `SELECT j.*` leaks internal columns; raw exception text returned; full API responses `console.log`ged in `Sidebar` | NEW-02, NEW-03, SEC-13, NEW-19, SEC-25 |
| Token/session storage | **FAIL** | Token, identity and base64 avatar in `localStorage` (the skill's own FAIL example) | SEC-10 |
| File uploads | **FAIL** | Base64-in-JSON, no MIME/magic-byte validation, stored as `LONGTEXT`; (CVs are stored but never served — design the download path safely from the start, SEC-28) | SEC-12, NEW-15, SEC-28 |
| Security headers / CORS | **FAIL** | No CSP/HSTS/nosniff/Referrer-Policy; hard-coded `localhost:3000` origin | SEC-18, SEC-27 |
| Dependencies | **FAIL** | `npm audit`: 12 vulnerabilities (10 high) incl. direct deps | SEC-24, SEC-22 |
| Logging & error handling | **FAIL** | `error_reporting(0)`, empty `catch` blocks, no audit log, no server-side logging | SEC-13, SEC-19 |
| Third-party integrations (SMTP) | **Partial** | STARTTLS used; sender account is an institutional mailbox (its password in source is a placeholder, SEC-03); silent fallback to PHP `mail()` | SEC-03, NEW-07, NEW-24 |
| Payments | **N/A** | No payment flow yet — apply the skill when "featured listings" (§5) is built | §5 |

**Tracked findings from this audit:** `SEC-23` (TODO · Security flaws), `SEC-24` (COMPLETE.md), `SEC-25` (COMPLETE.md), `SEC-26` (TODO · Security flaws), `SEC-27` (TODO · Security flaws), `SEC-28` (TODO · Security flaws)

---

# 4. Findings by scan pass (old §3b–§3l)

## 3b. 🆕 New findings from the 2026-11-28 re-scan

**Tracked findings:** `NEW-01` → TODO · Security flaws, `NEW-02` → TODO · Security flaws, `NEW-03` → TODO · Security flaws, `NEW-04` → TODO · Migration, `NEW-05` → COMPLETE.md, `NEW-06` → TODO · Bugs, `NEW-07` → TODO · Security flaws, `NEW-08` → TODO · Security flaws, `NEW-09` → TODO · Migration, `NEW-10` → TODO · Bugs


---

## 3c. 🆕 Second-pass findings (full read of `index.php`, 2026-11-28)

**Security**

**Back end / data**

**Front end**

**Tracked findings:** `NEW-11` → COMPLETE.md, `NEW-12` → COMPLETE.md, `NEW-13` → TODO · Bugs, `NEW-14` → TODO · Security flaws, `NEW-15` → TODO · Bugs, `NEW-16` → COMPLETE.md, `NEW-17` → TODO · Bugs, `NEW-18` → TODO · Bugs, `NEW-19` → TODO · Bugs, `NEW-20` → TODO · Bugs, `NEW-21` → TODO · Bugs, `NEW-22` → TODO · Quality-of-life, `NEW-23` → TODO · Bugs, `NEW-24` → TODO · Bugs, `NEW-25` → TODO · Bugs, `NEW-26` → TODO · Bugs, `NEW-27` → TODO · Bugs, `NEW-28` → TODO · Edge cases, `NEW-29` → TODO · Bugs, `NEW-30` → TODO · Quality-of-life


---

## 3d. 🆕 Fourth-pass findings (home/search/job-detail flow, 2026-11-28)

**Bugs & edge cases**

**Quality-of-life & practices picked up in this pass** (also added to §5–§7): global session-expiry handler (NEW-33), error-vs-empty state components (NEW-34), clear-filters + active chips (NEW-35), soft-delete/archive policy (NEW-31), one config module for site constants (NEW-40).

**Tracked findings:** `NEW-31` → TODO · Bugs, `NEW-32` → TODO · Bugs, `NEW-33` → TODO · Bugs, `NEW-34` → TODO · Bugs, `NEW-35` → TODO · Quality-of-life, `NEW-36` → TODO · Bugs, `NEW-37` → TODO · Bugs, `NEW-38` → TODO · Quality-of-life, `NEW-39` → TODO · Bugs, `NEW-40` → TODO · Quality-of-life, `NEW-41` → TODO · Quality-of-life


---

## 3e. 🆕 Fifth-pass findings (full back-end re-read + admin/employer dashboards, 2026-11-28)

### 3e-A. Corrections to earlier statements (so nobody builds on wrong assumptions)

| Earlier item | What it said | What the code actually does |
|---|---|---|
| SEC-09 | Tokens have a 7-day lifetime | `decodeTokenPayload()` never reads `exp` → tokens are valid **forever** (NEW-42) |
| NEW-33 | After 7 days the home list is blank until logout | Impossible on PHP (no expiry); becomes real only in the .NET build |
| NEW-15 | Oversize avatar is silently dropped | UI always shrinks avatars to ≤400 px JPEG; only direct API calls hit the 2.8M-char branch |
| NEW-27 | Contact ignores the fetch result | Worse: a *thrown* error also sets `sent = true` (`Contact.jsx:59-60`) |
| §4 "accent-insensitive `utf8mb4_unicode_ci`" | Implied the tables already use it | They do **not** — see NEW-45 |

### 3e-B. New findings

**Security / back end / database**

**Front end — admin & employer**

### 3e-C. Verified correct in this pass (don't re-investigate)
- Every SQL statement still uses prepared statements; dynamic `SET`/`WHERE` fragments come from fixed column lists (`update-profile`, `admin-update-user`, `admin-update-job`) — SQL injection: **PASS**. `update-profile` is a proper whitelist (no mass assignment).
- No `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`window.open` in `src/`; the only dynamic `href` that needs validation is `JobDetail.jsx:349` (SEC-11); that link already has `rel="noopener noreferrer"`. All `<img>` tags have `alt`.
- Logout clears all 8 keys that are ever written to `localStorage` (NEW-56 is about duplication, not a leak).
- `package.json`/lockfile: `axios 1.15.0`, `react-router-dom 7.14.1`, `vite 6.4.2`, `react 18.3.1`, `tailwindcss 4.2.2`; `npm audit` still reports 12 findings (1 low, 1 moderate, 10 high), all with a fix available (SEC-24).

### 3e-D. Practice notes picked up
- **API response envelopes are inconsistent** (this is why the client has `data.data?.jobs ?? data.jobs`): `get-jobs`/`get-saved-jobs` → `data.jobs`; `get-job` → `data` *is* the job; `get-applied-jobs`/`get-users` → `data` is a bare array; `admin-get-users` → `data.users`; `get-categories` → `data.categories` with `label`, while `admin-get-categories` returns raw rows with `name`. `get-saved-jobs` also overwrites the saved-row `id` with `job_id`. Define one envelope + one DTO per entity in the OpenAPI contract before the TS conversion.
- Add a **`clearSession()` + `useAuth()`** pair and a single **`useApiQuery`** hook before touching the dashboards (fixes NEW-48/49/50/56 together).

**Tracked findings:** `NEW-42` → TODO · Security flaws, `NEW-43` → TODO · Security flaws, `NEW-44` → TODO · Bugs, `NEW-45` → TODO · Bugs, `NEW-46` → TODO · Security flaws, `NEW-47` → TODO · Security flaws, `NEW-48` → COMPLETE.md, `NEW-49` → TODO · Bugs, `NEW-50` → TODO · Bugs, `NEW-51` → TODO · Bugs, `NEW-52` → TODO · Features to add, `NEW-53` → TODO · Bugs, `NEW-54` → TODO · Edge cases, `NEW-55` → TODO · Bugs, `NEW-56` → COMPLETE.md, `NEW-57` → TODO · Bugs


---

## 3f. 🆕 Sixth-pass findings (routing, shell, landing, foundations — 2026-11-28)

Method: re-extracted the archive, re-ran the metric checks (identical to the fifth pass), then read the files the earlier passes only skimmed. Every item below was confirmed in code; nothing was run (the app still has no `vite.config` or database).

### 3f-A. New findings


### 3f-B. Checked and disproved (don't chase)
- "The password show/hide button submits the login form" — **not a bug.** `Login`, `Register` and `Contact` give their toggle/secondary buttons an explicit `type="button"` (a quick per-line `grep` first suggested otherwise because the attribute is on the next line of multi-line JSX). Keep doing this and add the ESLint rule `react/button-has-type` so it stays true.

### 3f-C. Practice notes picked up
- Add `react/button-has-type`, `jsx-a11y/label-has-associated-control` and `jsx-a11y/anchor-is-valid` to the lint config (§7) — they would have caught NEW-63/64 mechanically.
- Add a **route manifest** (`routes.ts`) holding path, access rule (public / seeker / employer / admin), and default redirect, used by `PrivateRoute`, the header and the footer so links can't point at a route the viewer can't open (NEW-59, NEW-63).
- Add a **content review** step before launch: every number, superlative and security statement on Landing/About must have a source or be removed (NEW-61).

**Tracked findings:** `NEW-58` → TODO · Bugs, `NEW-59` → TODO · Bugs, `NEW-60` → COMPLETE.md, `NEW-61` → TODO · Bugs, `NEW-62` → TODO · Bugs, `NEW-63` → TODO · Bugs, `NEW-64` → TODO · Bugs, `NEW-65` → TODO · Quality-of-life, `NEW-66` → TODO · Bugs


---

## 3g. 🆕 Seventh-pass findings (design review of the Ember pack, 2026-11-28)

Method: rendered all six frames in headless Chromium, measured contrast ratios with the WCAG formula, compiled `tokens.css` with Tailwind 4.3.5, checked glyph coverage of the font packages and re-rendered the frames **with the real fonts** (the first screenshots used fallback fonts because the sandbox has no internet — layout was re-verified with Fraunces/Be Vietnam Pro loaded from the npm packages). Items marked ✅ are **fixed in the delivered `docs/design/` files**; the rest are open.

**Tracked findings:** `NEW-67` → COMPLETE.md, `NEW-68` → COMPLETE.md, `NEW-69` → COMPLETE.md, `NEW-70` → COMPLETE.md, `NEW-71` → COMPLETE.md, `NEW-72` → COMPLETE.md, `NEW-73` → COMPLETE.md, `NEW-74` → COMPLETE.md, `NEW-75` → TODO · Features to add, `NEW-76` → TODO · Quality-of-life, `NEW-77` → TODO · Quality-of-life, `NEW-78` → TODO · Practices, `NEW-79` → TODO · Quality-of-life, `NEW-80` → TODO · Practices


---

## 3h. 🆕 Eighth-pass findings (agent setup + Ember pack, 2026-11-28)

Method: unpacked `jobhot-update.zip` (19 files, no application code); ran `bash -n` on the script; compiled `tokens.css` with `@tailwindcss/cli` (tailwindcss 4.3.5); recomputed every contrast ratio claimed in `tokens.css`/`direction.md` with the WCAG formula; linted the six frames for landmarks, labels, button types, heading order, sizes and off-token colours; ran an ID/reference integrity check on this file; fetched the `frontend-design` skill page; spot-checked 12 earlier code findings against the last code archive.

### 3h-A. Agent setup (`AGENTS.md`, `CLAUDE.md`, script)


### 3h-B. Ember design pack


### 3h-C. Verified in this pass (don't re-investigate)
- `docs/design/tokens.css` revision 2 **compiles** with tailwindcss 4.3.5, and `glass`, `focus-ring`, `bg-ember`, `rounded-control` are emitted when used.
- **All 15 contrast claims recomputed** (ink/cream 17.31, muted/cream 7.06, ink/ember 5.85, white/ember 3.12, ember-deep/cream 5.44, ember-deep/white 5.73, ember-deep/ember-soft 4.78, muted/sunken 6.47, line-strong/white 4.39, line-strong/cream 4.16, line/cream 1.25, warn-ink/warn-soft 7.15, success 5.72, danger 5.56, info 6.15): every one matches the stated value within 0.05. Extra pairs for the build: ember-deep on sunken 4.98, muted on ember-soft 6.21, muted on white 7.44.
- Frames: `<html lang>` and viewport present everywhere; every `<button>` has `type`; icon-only buttons have `aria-label`; every input is labelled (wrapping `<label>` or `aria-label`); one `h1` per frame; no `<img>` without alt (there are none).
- `AGENTS.md` ↔ §A.1: the 13 skills match the script's list; `CLAUDE.md` correctly imports `@AGENTS.md`.
- Spot-checks against the last code archive (all still true): empty `<nav>` and `h-24` logo in `Header`; no role handling in `JobDetail`; 34 `<label>` vs 4 `htmlFor`; `index.html` has no manifest link; Landing's "#1 / mã hoá / hàng triệu" claims; `jobs.status` defaults to `'active'`; `.htaccess` holds only the Authorization pass-through; `Contact` sets `sent` in both `try` and `catch`; `Employer` reads `job.posted`/`job.type`; line counts 856 / 861 / 641; no `vite.config`; 0 TypeScript files.
- **Not verifiable here:** whether the application code changed since the last archive (this zip has no `src/` or `server/`). Send the code again if you want a fresh code scan.

### 3h-D. Practice notes picked up
- Make "rule exists in prose only" a review smell: every rule in `AGENTS.md` should point to the command or CI job that enforces it (NEW-82, NEW-85).
- Treat skills like dependencies: reviewed, pinned, committed, updated deliberately (NEW-84).
- Keep the backlog agent-sized: one index, small topic files, stable IDs, an ID-lint in CI (NEW-86).
- Design acceptance criteria should include keyboard behaviour (focus visibility on every surface, landmarks, skip link) alongside colour and size (NEW-87/88/89).

**Tracked findings:** `NEW-81` → COMPLETE.md, `NEW-82` → TODO · Practices, `NEW-83` → COMPLETE.md, `NEW-84` → TODO · Security flaws, `NEW-85` → COMPLETE.md, `NEW-86` → TODO · Practices, `NEW-87` → TODO · Quality-of-life, `NEW-88` → TODO · Quality-of-life, `NEW-89` → TODO · Quality-of-life, `NEW-90` → TODO · Quality-of-life


---

## 3i. 🆕 Ninth-pass findings (tool-based scan of the last code archive, 2026-11-28)

Method: copied the archive to a scratch folder; `npm ci` from the lockfile; a temporary 3-line `vite.config.js` (`react()` + `tailwindcss()` plugins) to get a baseline production build; ESLint 9 with `eslint-plugin-react`, `react-hooks`, `jsx-a11y` (recommended rules) plus `react/button-has-type`; `npm audit`; byte-level checks of the image assets; then a line-by-line read of `UserProfileModal` and a targeted read of `ForgotPassword`. Nothing was run against a database.


### 3i-B. Checked and not a bug (don't chase)
- **75 buttons lack `type`, but none of them is inside a `<form>`.** Every one of the 10 `<form>` blocks in `src/` (Login, Register ×2, ForgotPassword ×3, Contact, Employer ×2, UserProfileModal) was checked: all buttons inside them have an explicit `type`. So there is **no accidental-submit bug** today (consistent with §3f-B); `react/button-has-type` is still worth enforcing.
- `npm audit` is unchanged: 12 findings, all fixable with `npm audit fix` (SEC-24).

### 3i-C. Practice notes picked up
- Run the linter once now and **commit the baseline** (rule counts per file) so the new gate can be "no new problems" from day one, then burn the debt down by rule.
- Record bundle size, ESLint counts and `npm audit` counts in the PR description for every front-end PR until the CI budget exists.
- Never ship UI placeholders that look like data (`user@email.com`, `Người dùng`, `Nam`) — use empty states and disabled controls (NEW-92).

**Tracked findings:** `NEW-91` → TODO · Security flaws, `NEW-92` → TODO · Bugs, `NEW-93` → TODO · Quality-of-life, `NEW-94` → TODO · Quality-of-life, `NEW-95` → COMPLETE.md, `NEW-96` → TODO · Quality-of-life


---

## 3j. 🆕 Tenth-pass findings (the project was actually run, 2026-11-28)

Method: this pass stopped reading and linting the code in isolation and **ran it**. Installed PHP 8.3.6 and MariaDB 10.11.14 in a clean container, imported `server/jobhot.sql` exactly as a new developer would (`mariadb -uroot < jobhot.sql`, no extra flags), started the PHP built-in server over the imported database, and sent it real requests (including a hand-forged JWT). Separately, `npm ci`, the same temporary `vite.config.js` from the 9th pass, and `eslint@9` with the exact plugin set named in `AGENTS.md` §A (`react`, `react-hooks`, `jsx-a11y`, plus `react/button-has-type`) were installed and run for real, not estimated.

### 3j-A. New findings

- [ ] **NEW-105 · Build and asset numbers from the 9th pass are confirmed exactly, byte for byte.** Re-running `npm ci` + a 3-line `vite.config.js` + `vite build` on a fresh container reproduced the 9th pass's numbers precisely: build in 3.05 s, `index-*.js` 395.70 kB (115.46 kB gzip), `index-*.css` 41.84 kB (7.60 kB gzip), `Logo-*.png` 342.02 kB, and `md5sum` confirms `public/favicon.ico` and `src/assets/img/Logo.png` are byte-identical. No new information, recorded so NEW-93/NEW-94 can be marked **confirmed** rather than estimated.

### 3j-B. Agent-docs gap review (`AGENTS.md`, `CLAUDE.md`, `scripts/check-agent-skills.sh`)

The rules themselves read well and nothing in them is wrong, but running the project surfaced three gaps between what the docs assume and what the repo actually contains:

1. **The enforcement gate `AGENTS.md` describes does not exist yet** (NEW-103): no lint config, no test runner, no CI workflow, no pre-commit hook. An agent reading only `AGENTS.md` could reasonably assume "the gate" is already wired up and just needs to stay green; it needs to be *built* first. Recommend `AGENTS.md` state this plainly (see §A.5) so the first PR on this repo is "add the gate," not an assumption that it's running.
2. **Nothing tells an agent how to stand the project up locally** — there's a DB schema and a PHP API but no README/AGENTS section with the run commands, and (NEW-97/NEW-98) the obvious command (`mariadb -uroot < jobhot.sql`) silently produces a half-empty, mis-encoded database. Without this pass's findings, an agent would debug against data it doesn't realize is broken.
3. **`check-agent-skills.sh` only checks that skills are *installed*, not that the repo infrastructure they imply (lint config, test runner, CI file) exists.** That's fine as far as it goes — it does one job well — but it means "all skills installed" can be green while NEW-103's gate is still entirely missing; worth a one-line comment in the script so nobody reads a green run as "the repo is ready."

### 3j-C. Practice notes picked up
- **Run it, don't just read it.** Three separate items in this pass (NEW-97, NEW-98, NEW-104) were invisible to a careful code read and only surfaced by actually importing the SQL and executing the lint command — add "spin up the stack once" to the checklist for any agent's first session on this repo.
- **A seed file is a deliverable, not a side artifact** — it deserves the same import-it-and-check-row-counts verification as application code, ideally in CI (NEW-97/NEW-100).

**Tracked findings:** `NEW-97` → TODO · Bugs, `NEW-98` → TODO · Bugs, `NEW-99` → TODO · Bugs, `NEW-100` → TODO · Bugs, `NEW-101` → TODO · Bugs, `NEW-102` → TODO · Bugs, `NEW-103` → COMPLETE.md, `NEW-104` → COMPLETE.md


---

## 3k. 🆕 Eleventh-pass findings (measured, not read — 2026-11-28)

Method: the new archive has no application code, so the last code archive was re-run. Installed PHP 8.3.6 + MariaDB 10.11.14, imported the seed (after repairing it — see NEW-110), started `php -S 127.0.0.1:8081 -t server`, and sent real requests with a hand-forged unsigned JWT (SEC-01 still accepted it). Installed the npm deps with `npm ci`, added a dev proxy, `npm audit`/`npm outdated`, compiled `docs/design/tokens.css` with Tailwind 4.2.2. Scratch data: 200,010 `jobs` rows for the scale probe. Nothing in the repo was modified. Every number below is from a command that was run; anything not run is tagged `[code-read]`.

### 3k-A. New findings


### 3k-B. Verified correct in this pass (don't re-investigate)
- **No mass assignment on `register` or `update-profile`.** `register` with `role: "admin"`, `status: "suspended"` and `id: 1` created ordinary `user` rows; `update-profile` writes a fixed whitelist of columns (`full_name, phone, dob, gender, address, position, experience, skills, industry, bio, email, avatar, cv_*`) — the column names in the dynamic `UPDATE` come from that list, not from the request.
- Server-side password minimum (8) is enforced; email is trimmed; the duplicate-email check and login are **case-insensitive** (`CASE1@X.COM` → 409 after `case1@x.com`).
- The welcome email HTML-escapes the name (`htmlspecialchars`), so a markup-bearing name does not reach the email body as markup.
- SEC-05 and BUG-18 reproduce exactly as written (see annotations).
- With the repaired seed: users 14, categories 16, jobs 10, applications 6, saved_jobs 4, talent_pool 6; Vietnamese strings round-trip when imported with `--default-character-set=utf8mb4` and `SET NAMES utf8mb4`.
- A Vite dev proxy (`/server` → `http://127.0.0.1:8081`, path rewritten) makes the existing front end talk to the existing API unchanged.

### 3k-C. Practice notes picked up
- **Measure before assuming.** Four of this pass's findings (NEW-106, 108, 110, 115) were invisible in a code read; add "run the probe" tasks to the gate: a Vietnamese-search fixture suite, a 50 k-row list-size budget, and a seed-import check.
- **Seeds must not rot.** Use relative dates and freeze the clock in tests (NEW-107).
- **One command to a working dev stack** (`scripts/dev-up.sh`): DB container + seed + assertions + API + Vite proxy; document it in `AGENTS.md` and call it from the `SessionStart` hook (NEW-109).
- **Silent success is a bug.** Any server-side truncation, drop or ignore must be an explicit 4xx with a message the UI can show (NEW-111, NEW-115).
- Record the exact command next to every measured number in the PR (as done above).

**Tracked findings:** `NEW-106` → TODO · Bugs, `NEW-107` → TODO · Bugs, `NEW-108` → TODO · Bugs, `NEW-109` → COMPLETE.md, `NEW-110` → TODO · Bugs, `NEW-111` → TODO · Bugs, `NEW-112` → TODO · Practices, `NEW-113` → TODO · Bugs, `NEW-114` → TODO · Migration, `NEW-115` → TODO · Bugs, `NEW-116` → COMPLETE.md


---

## 3l. 🆕 Twelfth-pass findings (probed the running stack — 2026-11-28)

Method: new archive `jobhot-project.zip` (+ a standalone `TODO.md` identical to the one inside it). Application code (`src/`, `server/`) is **byte-identical** to the previous code archive; only `TODO.md`, `AGENTS.md`, `CLAUDE.md`, `scripts/check-agent-skills.sh` changed and `scripts/dev-up.sh`, `fix-seed.py`, `vite.dev.config.js` were added. The sandbox had no PHP or MariaDB, so this pass installed them (`apt`: php 8.3.6, MariaDB 10.11.14), imported the repaired seed (users 14, jobs 10, applications 6) and ran **~60 real requests** against `php -S` on `:8081`, including destructive admin calls on a scratch DB that was reset afterwards. Each finding below was checked against this file first (`grep`) and only added if absent; ✅ marks items whose evidence is a live run. New helpers: `scripts/bootstrap-container.sh`, `scripts/reset-db.sh`, `scripts/probe_api.py` (see §3l-F).

### 3l-A. Bugs, security and edge cases (live evidence)


### 3l-B. Features to add (not in §5 yet)


### 3l-C. Quality-of-life


### 3l-D. Practices to adopt


### 3l-E. Verified correct in this pass (don't re-investigate)

- **Responses and headers.** Every response is `application/json; charset=utf-8`; the CORS header is a single fixed origin (no wildcard); `OPTIONS` returns 200 with `POST, GET, OPTIONS`. (`X-Powered-By` exposure and the missing `Max-Age` are already tracked.)
- **Auth edge cases.** No token, `a.b.c` and `notajwt` → `401`; a valid-shaped token for a non-existent user id → `404 "Không tìm thấy thông tin người dùng."` (the forged-admin problem itself is SEC-01).
- **Body parsing.** `{bad`, `"str"` and `null` → `400 "Body JSON không hợp lệ."`; `[]` → `400 "Vui lòng nhập đủ thông tin."`.
- **Validation that works:** rating outside 1–5 / non-numeric / missing → `400`; `register` rejects a blank name, an invalid email and an email containing a zero-width character.
- **NEW-01 reproduced with numbers:** `login` for an existing email takes ~0.25 s (bcrypt) on all three tries, for an unknown email 0.00 s.
- **NEW-11 reproduced:** `forgot-password` for an existing email returns **500** `"Không thể gửi email. Thử lại sau."` when SMTP is unreachable; for an unknown email **200** with the generic message.
- **Foreign keys behave as NEW-16/NEW-21 describe:** deleting employer id 4 left its **7** jobs `active` with `employer_id = NULL`; deleting category 6 set `category_id = NULL` on its job; users 14 → 13, categories 16 → 15, jobs and applications unchanged.
- **`get-job` id handling:** `abc`, `0` → 400; `-1`, `99999999999999999999` → 404 (the loose cases are NEW-123).

### 3l-F. Reproduce it (all commands local; destructive ones change the scratch DB — reset afterwards)

```bash
bash scripts/bootstrap-container.sh          # bare Debian/Ubuntu container: installs php + MariaDB, starts MariaDB without systemd
bash scripts/reset-db.sh                     # drop + re-import the seed through fix-seed.py, asserts 14/10/6 + Vietnamese round-trip
php -S 127.0.0.1:8081 -t server &            # API (or: bash scripts/dev-up.sh for API + Vite)
python3 scripts/probe_api.py admin-delete-user --json '{"id":99999}' --as admin          # NEW-117  -> 200 "Đã xóa người dùng."
python3 scripts/probe_api.py admin-update-user --json '{"id":1,"status":"suspended"}' --as admin   # NEW-118 -> 200, status unchanged
python3 scripts/probe_api.py admin-add-category --json '{"name":"Z1","icon":"😀😀😀😀😀😀😀😀😀😀😀"}' --as admin   # NEW-119 -> 409
python3 scripts/probe_api.py register --json '{"fullName":"P","email":"pw1@x.vn","password":"        "}'   # NEW-120 -> 200
python3 scripts/probe_api.py get-job --qs '&id=1.5' --max 80                              # NEW-123 -> 200 (job 1)
bash scripts/reset-db.sh
```
(`probe_api.py --as admin` forges an unsigned token — it works only because of SEC-01 and the script refuses any non-localhost URL. The NFC/NFD check is in §3l-A NEW-124: build both forms with `unicodedata.normalize` and call `get-jobs&keyword=…`.)

### 3l-G. Practice notes picked up

- **A tool error can hide executed side effects.** One probe batch here returned "output was not valid UTF-8" (a `cut -c` in the pipeline split a Vietnamese character) *after* the destructive admin calls had already run. After any such error: assume the command ran, `bash scripts/reset-db.sh`, redo it with Python-side printing.
- **"200 + success message" is not evidence.** Every claim above was confirmed by re-reading the row afterwards (`select … from jobhot.users`), because the API's own message was wrong (NEW-117/118). Assert on state, not on the response text.
- **Reuse the helpers instead of writing throw-away probes**: `scripts/probe_api.py` + `scripts/reset-db.sh` make a scan reproducible in minutes and keep the forged-token mode pinned to localhost.

**Tracked findings:** `NEW-117` → COMPLETE.md, `NEW-118` → TODO · Security flaws, `NEW-119` → TODO · Bugs, `NEW-120` → TODO · Security flaws, `NEW-121` → TODO · Bugs, `NEW-122` → TODO · Bugs, `NEW-123` → TODO · Bugs, `NEW-124` → TODO · Bugs, `NEW-125` → TODO · Features to add, `NEW-126` → TODO · Features to add, `NEW-127` → TODO · Features to add, `NEW-128` → TODO · Features to add, `NEW-129` → TODO · Quality-of-life, `NEW-130` → TODO · Practices, `NEW-131` → TODO · Practices, `NEW-132` → TODO · Migration


---

# 5. State of the repo at the 10th–12th pass (old §A.5)

Historical. `AGENTS.md` → "State of the repo" holds the current verified state.

- **No gate exists yet.** *(fixed 2026-12-03: ESLint, Prettier, Vitest, CI, Dependabot and `scripts/check.sh` exist and are green; §3t, §3v)* The archive has no ESLint config, Prettier config, Vitest, CI workflow, pre-commit hook, `.env.example` or `vite.config.js` (`npm ls eslint` is empty; `package.json` has 4 devDependencies, none for quality). A.4's "hard gates" are the *target*. **First PR on the repo = add the gate** (NEW-103), then tick items against it. Until then, run the checks by hand and paste the output in the PR.
- **The documented seed import is broken** (NEW-97) and charset-unsafe (NEW-98). Until fixed, use: `(echo "SET NAMES utf8mb4;"; cat <fixed jobhot.sql>) | mariadb -uroot --default-character-set=utf8mb4`, then check row counts (`jobs` must be 10, `applications` 6).
- **Run the stack once before editing** (first session on this repo): MariaDB + `php -S 127.0.0.1:8081 -t server` + `npm run dev`. The PHP build reads DB/SMTP/JWT values from constants in `server/index.php`, connects as `root` with an empty password, and is **never to be exposed to a network** (SEC-01/02/03).
- **Front end and API are not connected out of the box** (NEW-109): `npm run dev` serves on 5173 but the app calls `/server/index.php` on its own origin and `vite.config.js` is missing *and* git-ignored. Verified fix: a dev proxy (snippet in `AGENTS.md`).
- `scripts/check-agent-skills.sh` proves skills are *installed*, not that the repo is ready; a green run says nothing about the gate above.
- Measured baselines to compare against in PRs: build 3.05 s, JS 395.70 kB (115.46 kB gzip), CSS 41.84 kB, ESLint 144 problems (327 with `react/prop-types`), `npm audit` 12 (1 low / 1 moderate / 10 high).

- **Tooling that now exists (12th pass):** `scripts/bootstrap-container.sh` (install + start php/MariaDB in a bare container), `scripts/reset-db.sh` (scratch DB back to the asserted seed), `scripts/probe_api.py` (real requests, UTF-8-safe output, localhost-only forged-token mode). They support scanning and the cutover contract suite (NEW-132); they are **not** a quality gate.



## 3m. Verification run (2026-12-05, split-origin CORS + front-end gate)

- **Finding, fixed in code (not compiled):** with the UI and the API on different origins (VER-02) the browser hides every response header except the CORS-safelisted ones from the page's script. `src/lib/api.ts` reads `Content-Disposition` for the CV download file name, and the API's `frontend` CORS policy exposed no headers, so the file name would silently fall back. Now exposed together with `Retry-After`, and preflights are cacheable for one hour (`Program.cs` and the harness copy; checks in `backend/tests/e2e/e2e.py`).
- **Finding, fixed:** a trailing slash in `VITE_API_BASE` / `VITE_API_URL` produced `//` in every REST path (`src/lib/config.ts`; 2 of the 4 new tests in `src/lib/config.test.ts` fail on the old code).
- **Front-end gate, run on this tree:** `tsc -b`, `eslint --max-warnings 0` and `prettier --check` clean; Vitest 21 files / 131 tests passed; `npm run build` OK (JS 352.39 kB, 105.86 kB gzip); `npm audit --audit-level=high` found 0 vulnerabilities.
- **Seed gate, run on this tree:** `bash scripts/check-seed.sh` against a local MariaDB 10.11 (users 14, categories 16, jobs 10, applications 6, saved_jobs 4, talent_pool 6, site_ratings 4; Vietnamese stored as UTF-8 through a latin1 client).
- **Not run here (at that time):** `dotnet build` / `dotnet test` / `backend/tests/run-e2e.sh`, the GitHub Actions jobs, and anything on a real Vercel deployment. The .NET SDK was installed later the same day: see 3n.

## 3n. API harness run (2026-12-05, forwarded headers, CORS, origin gate)

- **Environment:** `apt-get install dotnet-sdk-10.0` gives SDK 10.0.115 in the session; `api.nuget.org` is not reachable, so `dotnet restore` fails for `JobHot.Api` / `JobHot.Infrastructure` (EF Core, Pomelo, BCrypt) and the xunit project. `backend/tests/JobHot.Api.Harness` needs no packages and builds with 0 warnings under `TreatWarningsAsErrors`.
- **`bash backend/tests/run-e2e.sh`:** 157/157 (main instance), 25/25 (`e2e_proxy.py`, ten scenario instances), 18/18 start-up checks. This also ran the CORS checks written earlier the same day, which had been unrun until now.
- **Findings while testing (both were wrong test assumptions, not code defects):** ASP.NET steps past a forwarded hop only if that hop is trusted too, so `ForwardLimit=2` with address lists needs every proxy listed; and ASP.NET sends `Vary: Origin` only when more than one origin is configured. Both are now documented (`ForwardedHeadersSetup.cs`, `docs/custom-domain.md`).
- **Compiler finding:** .NET 10 has two `IPNetwork` types (`System.Net` and the obsolete one in `Microsoft.AspNetCore.HttpOverrides`); `ForwardedHeadersOptions.KnownIPNetworks` takes the first, so the file aliases it.
- **Mutation checks:** secret comparison forced to "trusted" → 11 checks fail; origin gate disabled → 6 checks fail. A first attempt with `if (false)` did not compile (warnings are errors).
- **Not run:** the real `JobHot.Api` build, `dotnet test`, GitHub Actions, a real Vercel / Caddy / second-origin deployment.

## 2026-12-19 (second pass) — real-stack probes

Measured on the real API (`backend/src/JobHot.Api`, Release build) against a seeded MariaDB 10.11, not the in-memory harness. Searches use the `keyword` parameter. `%`, `_`, `\` and `' OR 1=1` return 0 rows (escaped); `ky su`, `kỹ sư`, `Ky Su Du Lieu` and `dữ liệu` match with and without accents. A 20 000-character keyword gets 414. Forged, tampered and `alg:none` tokens: 401. Seeker on `/admin/*` and `/employer/*`: 403. `PUT /me/profile` with `role: admin` does not change the role. Findings are `NEW-191` to `NEW-196`; the fix for `BUG-18` is verified in `COMPLETE.md`.

## TS-13: form libraries in the bundle (2026-12-24)

`npm run build`: `react-hook-form` + resolver + `zod/mini` load as one lazy chunk (`authSchemas-*.js`, 61.83 kB, 21.51 kB gzip) on `/register` and `/forgot-password` only; the first-load chunks are unchanged (`index` 81.67 kB, `vendor` 182.94 kB). With the full `zod` import the chunk was 129.40 kB (40.21 kB gzip) and `node scripts/check-csp.ts` failed on `json-schema.org`.

## API-06: multipart uploads and projections (2026-12-24)

- `bash backend/tests/run-e2e.sh`: all HTTP, OpenAPI and start-up checks pass (harness on .NET 10.0.116; in-memory repositories, not EF).
- `bash scripts/openapi-v1.sh`: 65 operations (was 63: `PUT /me/cv`, `PUT /me/avatar`).
- `npm run typecheck | lint | format:check | build` pass; `npm test`: all pass, some skipped as before.
- `CADDY_BIN=<caddy 2.10.0> python3 scripts/smoke-caddy.py`: all checks pass. Note: Caddy reads `6MB` as 6,000,000 bytes, so the file uses `MiB` to match Kestrel.
- Application unit tests with a stand-in for xUnit: 207 passed. EF repositories (user, billing, password reset, helpers) compiled against stubs: 0 errors. Neither replaces `dotnet test`.
- `dotnet build` of the solution: not possible here (`api.nuget.org` returns 403).

## UI-01: screen audit and wireframes (2026-12-25)

- Built app (`npm run build`) on the stub API of `scripts/dark-check.py`, headless Chromium, 1280 and 390 px. Notes: `docs/design/research.md`.
- `/employer` at 390 px: `main.scrollWidth` 701, `clientWidth` 390; the document's `scrollWidth` stays 390 (`NEW-218`).
- `/admin` at 390 px: the table is wider than the screen but scrolls inside its own container (not a fault).
- `NEW-215` and `UI-20` (a) record the same 12 `a11y-check.py` findings; merge them when either is picked up.
- `scripts/check-trackers.py` failed once `UI-01` left Migration empty (it skipped empty categories); fixed, with a test in `scripts/trackers.test.ts`.
