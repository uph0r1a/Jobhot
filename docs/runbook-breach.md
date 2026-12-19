# Runbook: a personal-data breach (72-hour notification) — NEW-147

Status: **drafted 2026-12-14, not reviewed by a lawyer, never rehearsed.** Everything marked **[UNCONFIRMED]** is a legal point that a Vietnamese lawyer must settle (`NEW-145`, `DEP-21`); the technical steps are built from what this project really stores and runs. This page is not legal advice.

The clock matters: the write-ups the owner relied on (ADR `docs/decisions/ADR-frontend-host.md`, "Paperwork and duties") say a breach must be notified within **72 hours** under Law 91/2025/QH15 and Decree 356/2025/ND-CP. **[UNCONFIRMED]** whether that applies to an individual operator, who must be told, from which moment the 72 hours run, and the exact form. Until the lawyer answers, work as if it applies, starting from the moment you become aware (section 2).

## 0. Fill this in before go-live (owner)

| What | Value |
|---|---|
| Incident decision-maker (the person who calls it a breach) | the operator named in `VITE_OPERATOR_NAME` |
| Backup person who can act if the operator is unreachable | _name, phone_ |
| Lawyer to call | _name, phone, e-mail_ |
| Hosting provider's abuse / security contact | _from the provider's console_ |
| Where the incident log is kept | a private folder **outside git** (it will hold personal data), for example an encrypted file on the operator's own computer |
| Authority to notify **[UNCONFIRMED]** | _the lawyer names the body and the channel; the write-ups point to the Ministry of Public Security's cybersecurity department, which is not confirmed for the new decree_ |

Keep a printed or offline copy of this table. If the server is the thing that is down, a runbook stored only on it is no use.

## 1. What counts as a breach here

Personal data was, or may have been, **read, copied, changed, lost or made unavailable** by someone who should not have been able to. Examples that fit this system:

- someone signed in as another user, or read another user's CV, application or profile (an authorisation bug);
- a database dump, a backup, a `Storage__Path` file, the Data Protection key ring or `.env` leaked, or the server was accessed by a stranger;
- the SMTP account or the hosting account was taken over;
- a CV or avatar was served to the wrong person or became publicly reachable;
- the disk with the database or stored files was lost without a restorable backup (loss counts, not only theft).

Not a breach by itself: a failed sign-in storm that the rate limits stopped, a vulnerability scan, a bug that exposed nothing. Log these as "incident, no breach" (section 6) and move on.

What personal data exists (so you can say what was affected): `users` (name, e-mail, password **hash**, role, avatar), seeker profiles and CV files (`stored_files`, bytes under `Storage__Path`), employer profiles, `applications` and saved jobs, `contact_messages` and `site_ratings` (with an IP address for up to 12 months, `scripts/retention.sh`), `password_resets` (hashed codes) and `email_verifications` (digests only; the `refresh_tokens` table exists but the API does not use it yet), `admin_audit_log`. Sensitive data, in the sense of a CV with a photo, health or family details, is possible because CV files are free-form: say so to the lawyer. **[UNCONFIRMED]** whether it makes a difference.

## 2. First hour: contain and start the clock

1. **Write down the time you became aware** and how (alert, user report, provider mail). This is the start of the 72 hours unless the lawyer says otherwise **[UNCONFIRMED]**. Open an entry in the incident log (section 6).
2. **Do not delete anything and do not "clean up".** Evidence is in the logs, the database and the files.
3. **Stop the bleeding**, smallest step that works:
   - a bug that leaks data: take the affected route down, or stop the API container (`docker compose -f deploy/docker-compose.yml stop api`; for the `prod` project add `-p jobhot-prod`). The site then shows its error state, which is better than leaking;
   - leaked secret: rotate it with the table in `docs/configuration.md` ("Rotating a secret"): database password, `Security__HashKey`, SMTP password, `ForwardedHeaders__OriginSecret`, and for a suspected key-ring leak the key-ring step (everyone is signed out);
   - stolen sessions: sign everyone out by replacing the key ring (same document): access tokens are encrypted with it, so every token stops working at once (the API issues no refresh tokens yet, SEC-09, so there is nothing else to revoke; the `refresh_tokens` table exists but is empty);
   - one account taken over: suspend it in the admin tools first (the API checks the account's status against the database on every request, so its token stops working at once), then reset the password;
   - server access by a stranger: take the host off the network at the provider's console, keep the disk.
4. **Preserve evidence before changing more:** copy the API and proxy logs (`bash scripts/logs.sh`, or `docker compose logs --no-color > incident-<date>.log`), the `admin_audit_log` rows around the time, the provider's access log and a snapshot of the disk if the provider offers one. Store them with the incident log, not in git.

## 3. First 24 hours: find out what happened

Answer these and write the answers in the log. Say "unknown" when it is; do not guess.

- What happened, when did it start, is it over?
- Which data: which tables/files, which kinds of person (seekers, employers), **how many people**, and what fields (a CV file counts as everything inside it).
- Was it read, copied, changed or only lost? Is the data readable by the finder (password hashes are bcrypt and reset codes are HMAC digests, so they are not directly usable, but weak passwords can be cracked)?
- How did it happen, and is the hole closed? (`SEC-*` rows in `TODO.md` may already describe it.)
- What can happen to the people (identity theft, spam, phishing, a CV shown to the person's employer)? Rate it low / medium / high.

Useful queries (read-only, run on the real database with the operator's own account):

```sql
SELECT COUNT(*) FROM users WHERE created_at < '<time of the leak>';          -- people whose data existed then
SELECT COUNT(*) FROM stored_files WHERE created_at < '<time of the leak>';
SELECT id, action, created_at FROM admin_audit_log WHERE created_at >= '<start>' ORDER BY id;
```

## 4. By hour 72: notify

Decide with the lawyer, in this order. **Everything in this section is [UNCONFIRMED] until the lawyer fills it in.**

| Who | When | How | Status |
|---|---|---|---|
| The authority named in section 0 | within 72 hours of becoming aware | the form and channel the lawyer gives you; keep a copy and the proof of sending | [UNCONFIRMED] who and how |
| The affected people | _the lawyer says whether this is required, and when_; if you decide to tell them anyway, do it without delay when the risk to them is medium or high | e-mail from the site's own sender (`Email__Smtp__*`) and a notice on the site; plain words: what happened, what data, what you did, what they should do (change the password here and anywhere they reused it, watch for phishing), who to write to (`VITE_PRIVACY_EMAIL`) | [UNCONFIRMED] whether required |
| The hosting provider | at once if their system or account is involved | their security contact | recommended, not a legal point |
| The police | if a crime (intrusion, extortion) | local cyber-crime unit | **[UNCONFIRMED]** whether required |

If by hour 48 you still do not know enough, notify with what you have and say what is unknown; a lawyer will tell you whether a later update is allowed **[UNCONFIRMED]**. Missing the deadline to wait for certainty is worse than an incomplete notice.

Minimum content of a notice (adjust to the lawyer's form): who you are (operator name and address from `/privacy`), what happened and when, categories and approximate number of people and records, likely consequences, what you have done and will do, a contact person.

## 5. After: fix, tell, learn

1. Fix the cause with a normal change: a test that fails before the fix, `TODO.md` row, the usual gate (`npm run check`, `bash backend/tests/run-e2e.sh`, `dotnet test` where available).
2. Check `/health/ready`, sign in, request a password reset once (it proves the key and the mail settings together, as after any rotation).
3. Update `src/pages/Privacy.tsx` only if what you collect or who receives it changed, and bump `LEGAL_VERSION` together with `LegalDocuments.Version` (a test fails if they differ).
4. Within a week write what went wrong and what changes (no blame, no personal data) and add the follow-ups to `TODO.md`.
5. Keep the incident log for the period the lawyer gives **[UNCONFIRMED]**; delete evidence copies after that.

## 6. The incident log

One file per incident, kept as in section 0 (not in git, not on the web server). Copy this:

```
Incident <yyyy-mm-dd-n>
Became aware: <date time, time zone>   By: <alert / report / provider>
Decided it is a breach: <date time>    By: <name>      (or: "incident, no breach", with the reason)
What happened:
Data and people affected (tables/files, kinds of person, number or "unknown"):
Contained: <date time, what was done>
Evidence kept at: <place>
Authority notified: <who, date time, how, proof>        [UNCONFIRMED] rules
People notified: <how many, date time, text used>       [UNCONFIRMED] rules
Provider / police told: <...>
Cause and fix: <link to the TODO row / commit>
Lawyer consulted: <date, advice>
Closed: <date>      Lessons:
```

## 7. Rehearse it once (owner, 30 minutes)

Pick "an employer's CV download link was open to anyone for a day". Walk sections 2 to 4 on paper: who decides, which command contains it, which queries count the people, who is called, and fill in a log entry. Note what was missing and fix this page. A runbook nobody has used fails the first time it is needed.
