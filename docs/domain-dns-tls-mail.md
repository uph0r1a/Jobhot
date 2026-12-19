# Domain, DNS, TLS and mail (DEP-11)

What to do, in order, to put JobHot on a real domain with a valid certificate and mail that lands in inboxes. Companion files: `deploy/Caddyfile` (the proxy that gets the certificate), `scripts/domain-check.mjs` (checks every step below from the outside), `docs/custom-domain.md` (one site versus two: cookies, CSRF, `SITE_URL`) and `docs/decisions/ADR-frontend-host.md` (where the front end runs).

**Status: written and tested, not executed.** No domain was registered, no DNS record was created, no certificate was requested and no mail was sent from here. The repository side is done and tested: the Caddy HSTS switch (against a real Caddy 2.10.0, `scripts/smoke-caddy.py`) and the checker (23 unit tests; its HTTP/TLS part was run against a public site, its mail-DNS part could not be run live because this environment's resolver answers only address lookups). Everything marked **You** below needs an account or a decision that only the owner has.

Names used below: `jobhot.example` is the domain, `203.0.113.10` / `2001:db8::10` the server's addresses. Replace them.

## 0. Decide first

| Decision | Why it matters | Where it is recorded |
|---|---|---|
| The domain name, and who holds the registrar account | Everything else hangs off it. Use an account that is not one person's private mailbox, with 2-factor on. | **You** |
| Where the front end runs (Caddy on the VPS, or Vercel) | Caddy gets the certificate itself; on Vercel the host does, and section 3 does not apply. | `ADR-frontend-host.md` (VER-07) |
| One site (`jobhot.example`) or UI + API (`api.jobhot.example`) | Decides the DNS records in section 1 and the HSTS `includeSubDomains` question in section 5. | `docs/custom-domain.md` |
| The mail provider | Needs to be a transactional sender or a domain mailbox that publishes DKIM keys for **your** domain. A personal or institutional mailbox is what NEW-07 is about. | **You** |

## 1. DNS records (at the registrar or a DNS host)

Create these. Lower TTLs (300 s) while setting up, raise them (3600 s) once it works.

| Name | Type | Value | Notes |
|---|---|---|---|
| `jobhot.example` | `A` | `203.0.113.10` | The server that runs Caddy. Must exist **before** Caddy first starts (section 3). |
| `jobhot.example` | `AAAA` | `2001:db8::10` | Only if the server has a routable IPv6 address, and port 80/443 are open on it. A wrong AAAA breaks IPv6 visitors and certificate issuance, so leave it out when unsure. |
| `www.jobhot.example` | `CNAME` | `jobhot.example.` | Optional. If used, add the name to the Caddy site address, otherwise Caddy has no certificate for it. |
| `api.jobhot.example` | `A`/`AAAA` | same server, or the API host | Only for the split layout (`docs/custom-domain.md`). |
| `jobhot.example` | `CAA` | `0 issue "letsencrypt.org"` | Names the authority allowed to issue (Caddy uses Let's Encrypt, with ZeroSSL as a fallback: add `0 issue "sectigo.com"` too if you want the fallback to keep working). Optional but cheap protection. |
| `jobhot.example` | `TXT` | SPF, section 4.1 | Exactly one SPF record. |
| `<selector>._domainkey.jobhot.example` | `TXT` or `CNAME` | from the mail provider, section 4.2 | One per sender. |
| `_dmarc.jobhot.example` | `TXT` | DMARC, section 4.3 | Start with `p=none`. |
| `jobhot.example` | `MX` | the provider's inbound servers | Only if you receive mail at the domain (a `contact@`, `postmaster@` or `dmarc@` mailbox). A send-only domain needs none, but give the `Reply-To` and DMARC report addresses a real mailbox somewhere. |

Check what the world sees (not what the registrar's screen says):

```bash
node scripts/domain-check.mjs --domain jobhot.example --expect-ip 203.0.113.10 --dkim-selector <selector> --skip-http
```

DNS changes spread at the speed of the old TTL. To ask a specific resolver, or the domain's own name servers, add `--dns-server 1.1.1.1` (repeatable).

## 2. What the server needs open

Ports **80 and 443** (TCP; and 443/UDP if you want HTTP/3) reachable from the internet, and nothing else except SSH. Caddy answers the certificate challenge on 80/443 and redirects `http://` to `https://` on its own. A firewall rule or a cloud security group that closes 80 is the usual reason issuance fails (server hardening: DEP-12).

## 3. TLS (Caddy gets and renews the certificate)

`deploy/Caddyfile` uses `{$SITE_ADDRESS}` as its site address. With a domain name there (`SITE_ADDRESS=jobhot.example`), Caddy requests a certificate on first start and renews it by itself, well before it expires. Nothing else to configure. What can go wrong:

- **The domain did not resolve to this server yet.** Issuance fails and Caddy retries with back-off; failed attempts are rate-limited by the authority. Run the DNS check of section 1 first, and only then start (or restart) Caddy.
- **The certificate store is not persistent.** Caddy keeps certificates and its account key in its data directory (`/data` in the official image). If a container restart wipes it, every restart asks for a new certificate and the rate limit eventually blocks you. Mount a volume on `/data` (and `/config`) in the compose file (DEP-03).
- **First try: use the staging authority.** Add `acme_ca https://acme-staging-v02.api.letsencrypt.org/directory` to the global options block of the Caddyfile for the first run; browsers will not trust that certificate, but a green run proves DNS, ports and the volume. Remove the line afterwards and clear the staging data (`docker volume rm`, or delete the `caddy/certificates` folder) so the real one is requested.
- **Behind another proxy or CDN** (Cloudflare orange cloud, a load balancer that terminates TLS): Caddy cannot complete the challenge itself. Then terminate TLS there, keep the origin on https with the CDN's origin certificate, and do not enable HSTS at the origin until that chain is verified.

Verify: `node scripts/domain-check.mjs --domain jobhot.example` must show `PASS` for `Certificate names`, `Certificate expiry`, `HTTP to HTTPS` and `HTTPS site`. A `WARN` of "N days left; renewal should already have happened" with fewer than 30 days means renewal is failing: read the Caddy log.

## 4. Mail: a dedicated sender with SPF, DKIM and DMARC (NEW-07, NEW-24)

The API sends mail through SMTP (`Email:Smtp:*`, `backend/src/JobHot.Infrastructure/Email/EmailMessage.cs`). Nothing is read from source files. Set, as environment variables of the API container (or user-secrets in development):

| Variable | Example | Note |
|---|---|---|
| `Email__Smtp__Host` | `smtp.provider.example` | Empty = nothing is sent; the API logs the code in development. |
| `Email__Smtp__Port` | `587` | 587 = STARTTLS, 465 = implicit TLS. |
| `Email__Smtp__EnableSsl` | `true` | Keep on. |
| `Email__Smtp__User` / `Email__Smtp__Password` | from the provider | A credential made for this application only, never a person's mailbox. Keep it out of git and out of `VITE_*` variables. |
| `Email__Smtp__FromAddress` | `no-reply@jobhot.example` | Must be on **your** domain, or DMARC alignment fails (4.3). The built-in default `noreply@jobhot.vn` is a placeholder: set this. |
| `Email__Smtp__FromName` | `JobHot` | |
| `Email__Smtp__SiteUrl` | `https://jobhot.example` | The base of every link in a mail (NEW-24). Without it the "log in" button is left out. |

### 4.1 SPF: which servers may send for the domain

One TXT record at the domain, copied from the provider's setup page, for example:

```
jobhot.example.  TXT  "v=spf1 include:_spf.provider.example -all"
```

Rules the checker enforces: exactly one `v=spf1` record (two = permanent error), it ends in `-all` (or `~all` while testing), never `+all`, and no more than 10 DNS-lookup mechanisms in total (`include`, `a`, `mx`, `ptr`, `exists`, `redirect`).

### 4.2 DKIM: the provider signs each message

Add the record the provider shows, at `<selector>._domainkey.jobhot.example` (a `CNAME` to the provider, or a `TXT` holding `v=DKIM1; k=rsa; p=<public key>`). Ask for a 2048-bit key. Only then turn signing on in the provider's panel. Pass the selector to the checker: `--dkim-selector <selector>`.

### 4.3 DMARC: what receivers do when SPF and DKIM do not line up

Roll it out in steps; each one for about two weeks while you read the reports:

1. `_dmarc.jobhot.example TXT "v=DMARC1; p=none; rua=mailto:dmarc@jobhot.example"` (observe only; the checker warns, on purpose).
2. `p=quarantine; pct=25`, then `pct=100` (failures go to spam).
3. `p=reject` once every legitimate sender (the app, the provider's bounce domain, a newsletter tool if you add one) shows as aligned in the reports.

The `rua` address must be a mailbox someone reads, or a reporting service. Alignment means the domain in the `From:` header matches the domain that SPF (envelope sender) or DKIM (`d=`) authenticated: another reason the sender address has to be on your domain.

### 4.4 Prove it

1. `node scripts/domain-check.mjs --domain jobhot.example --dkim-selector <selector> --skip-http` is all `PASS` (a `WARN` for `p=none` is fine at step 1).
2. Trigger one real mail (the password-reset flow to an address you control, in staging first) and open the full headers: you want `spf=pass`, `dkim=pass` and `dmarc=pass` in `Authentication-Results` (in Gmail: "Show original").
3. Send one to a second provider (Outlook.com, a university address) as well; they filter differently.

### 4.5 Starter option: a Gmail account (owner's choice, 2026-12-14)

Until there is a domain and real mail volume, the API can send through a Gmail account, as the old PHPMailer set-up did. Use a **new account made only for JobHot** (never a personal one) with 2-step verification on, then create an **app password** (Google Account, Security, 2-Step Verification, App passwords; 16 characters). The existing SMTP code needs no change:

```
Email__Smtp__Host=smtp.gmail.com
Email__Smtp__Port=587
Email__Smtp__EnableSsl=true
Email__Smtp__User=<the Gmail address>
Email__Smtp__Password=<the 16-character app password>
Email__Smtp__FromAddress=<the same Gmail address>
Email__Smtp__FromName=JobHot
Email__Smtp__SiteUrl=https://<your domain>
```

What it costs: a free account sends to about 500 recipients a day and is not meant for high-frequency application mail (so reset codes can be delayed or refused on a busy day); the sender shows as a Gmail address; and Google is outside Vietnam, so the privacy text must say so (`NEW-146`, ADR section "DEP-21 decision record"). SPF, DKIM and DMARC for **your** domain do not apply to this option (Google signs for `gmail.com`), so skip 4.1 to 4.3 and step 1 of 4.4; the other steps still do. Check that the VPS provider lets outbound port 587 through. Not tested from here (no account, no network route): send one reset mail to a second provider and read `Authentication-Results` before relying on it.

## 5. HSTS: only once https is verified

HSTS tells a browser to refuse plain http for the domain for a given time. If https then breaks (an expired certificate, a subdomain without one), those browsers cannot click through the warning, and you cannot undo it for them before `max-age` runs out. So it is **off until you switch it on**: the proxy sends the header only when `HSTS_VALUE` is set in the proxy's environment, and only on https responses (tested, `scripts/smoke-caddy.py`).

Go/no-go before step 1: `domain-check` is green with `HSTS` as its only `WARN`; the certificate has renewed at least once, or you have watched a renewal in the Caddy log (or renewed on purpose); every subdomain you plan to cover answers on https.

Ramp (set `HSTS_VALUE`, redeploy the proxy, re-run `domain-check`, wait):

| Step | `HSTS_VALUE` | Wait |
|---|---|---|
| 1 | `max-age=300` | a day |
| 2 | `max-age=86400` | a week |
| 3 | `max-age=2592000` (30 days) | a month |
| 4 | `max-age=31536000` (one year) | steady state |

`includeSubDomains` goes in only when **every** present and future subdomain (`api.`, a mail or status host, a forgotten test name) serves valid https; add it at step 4, not before. Do not add `preload` unless you mean to be on the browsers' built-in list: removal takes months. To back out: set `max-age=0` and keep serving a valid certificate until the old `max-age` has passed.

## 5b. The Content-Security-Policy: first deploy in report-only mode

`deploy/Caddyfile` sends a real policy (`default-src 'self'`, no `unsafe-inline`, no `unsafe-eval`; the one outside source is the Google Maps frame on the contact page). `node scripts/check-csp.mjs` proves from the build that nothing in `dist/` needs more, and `python3 scripts/csp-browser-check.py` (CI job `proxy`) loads 11 routes of the build in headless Chromium behind the real, enforced policy and fails on any violation; it was run clean on 2026-12-05. It uses a stub API, so it cannot see what real data adds (for example a company logo from a host the policy blocks: logos may be any https image, so that is allowed). So the first time a policy goes live, or after you change it, set `CSP_REPORT_ONLY=1` in the proxy's environment: browsers then log every violation in the console and block nothing. Open the home page, a job, the login, the contact page and an employer dashboard with the console open; when it stays quiet, unset the variable. If the API ever runs on another origin, list it in `CSP_CONNECT_SRC` (for example `https://api.jobhot.example`).

## 6. After it is live

- Re-run `node scripts/domain-check.mjs --domain jobhot.example --dkim-selector <selector>` after any DNS, provider or proxy change, and put it in a monthly reminder; `WARN` on certificate expiry under 30 days is the early alarm.
- When the domain, its DNS host or the registrar account changes hands, rotate the mail credential and the DKIM key.
- Record in `docs/deploy.md` section 14 (DEP-13) which DNS host and mail provider are used and who can log in to each.

## What the repository does not do

It does not register a domain, create DNS records, choose or pay a mail provider, request the first certificate for you, or send test mail. Those are the owner's steps in sections 0, 1 and 4; `DEP-11` stays open in `TODO.md` until they are done and `domain-check` is green on the real domain.
