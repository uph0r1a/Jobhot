# ADR 0003 — Employer slice: what exists, and the job-lifecycle rules chosen

Status: accepted (2026-12-01) · owner review welcome on rules 1–4

## Context

The PHP API only ever had two employer actions (`get-employer-profile`, `update-employer-profile`). Everything else the employer
screen shows — creating, editing, closing jobs, listing applicants, changing their status, viewing CVs — is local state in the
front end with no server behind it. TODO §9 lists those endpoints as "missing today", so this slice both *migrates* the two actions
and *builds* the missing REST surface (`/api/v1/employer/...`). The legacy `?action=` adapter only gets the two real PHP actions.

## Rules (all enforced in `EmployerService`, ownership always checked in the query itself)

1. **A new posting is `pending`.** An administrator approves it (the existing `approve-job` flow) before it is public.
2. **Closing is immediate; re-opening goes back to `pending`.** An employer cannot publish a posting without approval, even a
   previously approved one. (Open question: should a re-open of a *previously approved* job skip approval?)
3. **A job with applications cannot be deleted** (409 `job.has_applications`; close it instead). The delete is one atomic
   `DELETE … WHERE NOT EXISTS (applications)` statement. The schema has `ON DELETE CASCADE`, so without this rule one click would silently
   erase every candidate's application.
4. **Deadlines are required, `yyyy-MM-dd`, and not in the past — evaluated as "today" in Vietnam (UTC+7, no DST).**
5. **Other employers' jobs and applicants are always `404`**, never `403`, so ids cannot be probed.
6. **Applicant lists carry contact details and a `hasCv` flag, never the avatar or CV bytes.** The CV has its own download route; it decodes
   the stored data URL, serves it as an attachment with a sanitised file name and only from an allow-list of content types
   (`nosniff` + `no-store` come from the global headers). Real file storage replaces the base64 column in a later slice (SEC-12).
7. **A posting snapshots the company profile at creation** (the legacy schema repeats company fields on every job row). Editing the
   company profile later does not rewrite existing postings; the schema redesign (TODO §9 step 3) removes the duplication.
8. **Account must be an active employer *now*** (checked in the database on every request, like the seeker slice).

## Differences from the PHP `*-employer-profile` actions

| PHP | .NET |
|---|---|
| any signed-in user may call them | active employers only (a seeker gets 403) |
| blank e-mail overwrites the real one | blank e-mail leaves it unchanged |
| e-mail of another account → DB error 500 | 409 `profile.email_taken` |
| empty strings stored as `''` | stored and returned as `null` |
| any `website` string (incl. `javascript:`) | must be `http(s)://` |
| no length limits (DB error 500) | validated against the column sizes (400) |

## Not done in this slice

- `PUT /employer/company/logo` (needs file storage first).
- The front end's Employer screen still keeps jobs/candidates in local state; wiring it to these endpoints (and proxying `/api` in Vite)
  is a separate front-end task.
- The admin side of the lifecycle (approve / reject / delete any job) is the next slice (`approve-job`, `delete-job`, `admin-*`).
