# Personal data: what the system does, and what a person must still do by hand

Not legal advice. A Vietnamese lawyer has to confirm it (`GO-07`, `DEP-21`).

## In the product

| Need | Where |
|---|---|
| Consent at sign-up, with the version and time stored | sign-up form; `users.consent_version` / `consent_at` |
| Consent for accounts with no record | notice on `/account`, `/settings`, `/employer`; until answered, the API refuses profile, CV, avatar, company and job changes, applications, messages and turning on "open to work" |
| Copy of my data | `/settings` (download) |
| Delete my account | `/settings`. Applications (without cover letter or CV) and invoices stay |
| IP addresses | only the network part is stored (IPv4 /24, IPv6 /48); blanked after 12 months by `scripts/retention.sh` |

## Requests by e-mail

Time limits under Decree 356/2025/ND-CP as summarised by EY (March 2026); confirm them against the Decree. Acknowledge within **2 working days**. Then:
access or correction **10 days**; withdrawal, restriction or objection **15 days**; deletion **20 days** (longer where processors are involved, and one extension).
Answer only to the account's own address.

Not covered by the download or the delete button, so handle by hand: contact-form messages sent under the person's address, text about them in other people's
notifications, the admin audit log, and database backups until they rotate out.
