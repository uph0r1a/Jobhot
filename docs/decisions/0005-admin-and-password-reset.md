# ADR 0005 — Admin slice and password reset

Status: accepted (2026-12-03) · owner review welcome on rules 1–5

## Context

After ADR 0003 an employer's new posting is `pending` and "an administrator approves it" — but nothing in .NET could approve
anything, so on .NET no posting could ever go public. The admin side (11 `admin-*` actions plus `approve-job` / `delete-job`) and the
three password-reset actions (`forgot-password`, `verify-otp`, `reset-password`, used by the Forgot Password page) were the
remaining `501`s that blocked a PHP-free deployment.

Both slices exist twice, like every migrated slice: REST under `/api/v1` (what the new screens call) and the legacy
`/index.php?action=` adapter (what the old contract and the Forgot Password page call). Both go through the same services.

## Admin rules (all in `AdminService`; the role is re-checked in the database on every request)

1. **Administrator accounts cannot be edited or deleted here** (403 `admin.protected_account`), and **nobody can be promoted to
   administrator** (403 `admin.role_not_assignable`). PHP accepted `role=admin` for any user (SEC-19). The user list never contains
   administrators.
2. **Every write says what it did.** Unknown id → 404, protected account → 403, taken e-mail / category name → 409, approving an
   already-active job → 409 `job.already_active`. PHP answered `success` for rows that did not exist.
3. **Enums and lengths are validated** (role `user|employer`, status `active|suspended`, job status `pending|active|closed`, name ≤ 100,
   title / company ≤ 200 …). A blank required field is a 400, never a silent write. A `PATCH` with nothing to change is a 400.
4. **Deleting an employer closes their postings first, in the same transaction** (NEW-16: the foreign key would otherwise leave live
   postings with no owner). Their applications and the candidates' own data are untouched. Since schema patch 004 (ADR 0008)
   deleting an account or a posting is a **soft delete** (`deleted_at`): a posting is hidden and closed but its applications are kept (NEW-31), an
   account is suspended, hidden and keeps its e-mail reserved. (Before 004 a posting's applications were removed by the database cascade.) The admin
   dialog states how many applications are kept; employers can still delete a posting only while it has none (ADR 0003 rule 3), moderators can always.
5. **Deleting a category keeps its jobs** (they lose the category; foreign key `SET NULL`), and the dialog says how many.
6. REST lists are **paged and filtered on the server** (BUG-33); the legacy actions still return everything (the old contract has no paging).
   The `applicants` column of a legacy job row is now the real application count (the stored column was never updated, BUG-18).

## Password-reset rules (all in `PasswordResetService`)

1. **Codes and tokens are stored only as keyed hashes** (HMAC-SHA256, key `Security:HashKey`), in the new `password_resets` table
   (`backend/db/002_password_resets.sql`). The old `otp_tokens` table kept the code in plain text (SEC-15). The application refuses to
   start outside Development without the key.
2. **5 wrong guesses kill the code** (SEC-06); the same message is returned for "wrong", "expired" and "none requested".
3. **The reset token is random (256 bit), bound to the e-mail, valid 15 minutes and spendable once** — spent *before* the password is
   written, with an atomic conditional `UPDATE`, so a race cannot reset twice. PHP's token was a forgeable stateless value (SEC-02, NEW-12).
4. **"Forgot" answers identically for known and unknown addresses** and the mail is sent from a background queue, so neither the body nor
   the response time reveals whether an account exists (NEW-11). Per account: at most one code per 45 s and 5 per hour, on top of the
   per-IP auth rate limit (which now also covers these three actions).
5. A successful reset closes every other open request for that account. The password rules are the registration rules (8–72 bytes).

## Mail

`QueuedEmailSender` (request side) → in-process channel → `EmailDispatcher` → `SmtpEmailTransport` (framework `SmtpClient`, no new
package) when `Email:Smtp:Host` is set, otherwise `LoggingEmailTransport`: nothing is sent, and **only in Development** the plain-text
body (containing the code) is logged so the flow can be tried locally. The welcome mail PHP sent on registration is sent again.
Credentials come from user-secrets / environment variables, never from the repository.

## Sessions end when the password changes (SEC-16)

Access tokens are stateless, so they cannot be "deleted". Instead each token carries its issue time (`iat`, whole seconds) and the account
stores `users.password_changed_at` (UTC, whole seconds; `backend/db/003_session_revocation_and_audit.sql`). `AccountAccessService` — which
already re-reads the account on every request — refuses a token issued before that time with 401 `auth.session_revoked` ("Mật khẩu đã được
thay đổi. Vui lòng đăng nhập lại."); the front end clears the stored session on any 401. Both stamps are whole seconds, so a login in the same
second as the reset is not mistaken for an old session. Tokens issued before this shipped have no `iat`: they keep working until the first
password change of their account, then die with the rest. Suspending an account already ended its sessions (SEC-09).

## Audit trail (SEC-19)

Every successful administrator write is appended to `admin_audit_log` by `AdminService`: who (admin id), what (`user.update`, `user.delete`,
`job.update`, `job.approve`, `job.delete`, `category.create|update|delete`), a **snapshot** of the target read *before* the write (so a deleted
user or job can still be named) and the changed **field names** — values only for role and status, never passwords or e-mail addresses.
Rejected or no-op writes (404, 403, 409, validation) are not recorded. The log is append-only by construction: the `IAuditLog` port has no
update or delete, and there is no foreign key on `admin_id`, so entries outlive accounts. It is shown newest-first on the admin "Nhật ký"
tab (`GET /api/v1/admin/audit-log`, filter by action). If writing the entry fails the request fails with a 500 *after* the change was made —
chosen over silently losing the record; the next read of the log tells the administrator what happened. Reads are not audited.

## Inbox for administrators

Read-only: `GET /api/v1/admin/messages` (contact-form messages, search, paged), `GET /api/v1/admin/ratings/summary` (count, average,
distribution) and `GET /api/v1/admin/ratings` (paged, filter by 1–5 stars). The sender's IP address (stored for rate-limit forensics) is never
returned. Text is displayed as plain text. There is no "mark as handled" yet: the stored `notified_at` column means "an e-mail told the
administrator" (a future mailer), not "read".

## Not done

- No "handled" state or reply workflow for contact messages; the admin replies from their own mail client (`mailto:`).
- The audit trail covers administrator actions only, not logins, failed logins or password resets.
- The queue is in-process: a mail queued during a crash or restart is lost (acceptable for a 5-minute code; revisit for anything else).
- The SQL and the EF repositories could not be compiled or run in the authoring environment (no NuGet access); see the PR notes.
