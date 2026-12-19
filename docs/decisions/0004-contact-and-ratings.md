# ADR 0004 — Contact form and site ratings

Status: accepted (2026-12-01) · replace the storage step when the mailer slice lands

## Context

PHP `contact` e-mails the administrator through SMTP (with committed credentials) and **answers "sent successfully" even when the mail
fails** — the exception is swallowed. `submit-rating` inserts into `site_ratings` (rating, comment, IP). Both are anonymous and unlimited,
so both are spam vectors. The e-mail provider (MailKit, credentials from secrets) belongs to the OTP/e-mail slice and does not exist yet.

## Decisions

1. **Contact messages are stored first.** `POST contact` writes a row to a new table `contact_messages` and only then says "sent"; the
   claim is therefore true even with no mail provider. `notified_at` stays `NULL` until a mailer has informed the administrator —
   the mailer slice will send what is un-notified and stamp the column (a durable outbox, so a mail outage loses nothing).
2. **A forward-only SQL patch, not a hidden migration:** `backend/db/001_contact_messages.sql` (`CREATE TABLE IF NOT EXISTS`).
   `scripts/reset-db.sh` now applies `backend/db/*.sql` after the seed; any other database needs the same file applied **before deploying
   the API**. EF migrations replace this folder at the schema redesign (TODO §9 step 3).
3. **Separate per-IP hourly rate limits** for the two anonymous forms: contact 5/hour, ratings 10/hour (`RateLimiting:ContactPermitsPerHour`,
   `…RatingPermitsPerHour`), on top of the 10/min sign-in limit. 429 carries `Retry-After`. (Behind a proxy enable `ForwardedHeaders`.)
4. **Input rules:** line breaks are removed from name and e-mail at the door (they will become mail headers later — header injection),
   the message keeps its line breaks; name ≤ 100, message ≤ 5,000, rating comment ≤ 1,000 characters; request bodies stay under the 1 MB default.
5. The client IP is stored as PHP did (it is the only abuse signal). Decide a retention period before launch.

## Differences from PHP

| PHP | .NET |
|---|---|
| mails the admin; says "sent" even if the mail failed | stores the message; says "sent" only after it is stored |
| name used raw in the mail subject | single-line name; nothing is mailed yet |
| no length limits | 100 / 5,000 / 1,000 characters |
| unlimited anonymous posts | 5 contacts and 10 ratings per IP per hour |
| `(int)` cast accepts `4.9` as 4 | a rating must be an integer 1–5 |

REST: `POST /api/v1/contact` → 202, `POST /api/v1/ratings` → 201; same validation, RFC 7807 errors with codes.

## Not done

- Reading messages/ratings (an admin view comes with the admin slice) and notifying the administrator (mailer slice).
- Captcha / honeypot; revisit if the per-IP limits prove too weak.
