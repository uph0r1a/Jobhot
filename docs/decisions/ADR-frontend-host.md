# ADR — Front-end host, plan, domain layout and API routing (VER-07, implements DEP-17)

**Interim override (2026-12-14, the owner): stay on Vercel for now.** The owner may keep the front end on Vercel while the site is built and decide later; the work for that is active again (`VER-03` proxy, `VER-04` public variables, `VER-05` previews on staging, `VER-01`/`VER-02` checks) and stays reversible. What this does **not** change: the API and MariaDB still need a server of their own (Vercel runs only the static build and the `/api` proxy), the `*.vercel.app` name works for the UI but gives no DNS for mail (so the Gmail starter sender, below), Vercel Hobby is for non-commercial use only (Pro, about $20 a month, once the site is commercial), and a Vercel proxy sends every request body, CVs included, through servers outside Vietnam. Option A below remains the target for a commercial launch.

Status: **accepted (2026-12-14, by the owner, in answer to the five questions at the end).** Decision: **option A**, one VPS running Caddy, one domain, one origin. **Still open: the domain name and the provider's name** (see "DEP-21 decision record"). They block go-live (`DEP-11`, `DEP-21`), not the build.

## Context

- The front end is a static Vite build (`dist/`); the API is the ASP.NET Core service, which serves both the REST `/api/v1/…` routes and a legacy `/index.php?action=…` adapter. The PHP build must never be exposed (SEC-01/02/03).
- Planned production shape (B.5, 12.1): one domain, Caddy in front, MariaDB private. Same origin for UI and API means **no CORS in production** (SEC-27) and plain `SameSite` cookies when tokens move out of `localStorage` (SEC-10).
- Hosting options considered in B.5: (A) one VPS with Docker Compose + Caddy, (B) static front end on a CDN/static host with the API elsewhere, (C) hybrid.
- Plan terms, checked on 2026-12-14 against Vercel's own pages (`vercel.com/docs/limits/fair-use-guidelines`, `vercel.com/docs/plans/hobby`): the Hobby plan is restricted to non-commercial, personal use, and all commercial use needs a Pro or Enterprise plan (Pro is listed at $20 a month on the pricing page, plus usage). Cloudflare Pages' and Netlify's commercial terms were **not** read for this ADR.
- Facts about the code that shape the routing (re-checked in the repository on 2026-12-14):
  1. `src/lib/api.ts` sends the public, seeker and contact pages to the **legacy** endpoint (`API = VITE_API_URL || '/server/index.php'`), while the employer and admin screens and `rest()` use `/api/v1/…`. The proxy must forward `/server/index.php` to the API's `/index.php` until the front end is moved to REST (`NEW-134`, still open).
  2. The API only honours `X-Forwarded-For` / `-Proto` when `ForwardedHeaders:Enabled=true`. Trusted networks and proxies are read from `ForwardedHeaders:KnownNetworks` / `KnownProxies` (`NEW-133`, done: a list replaces ASP.NET's loopback-only default, so Caddy's network must be listed). Without it every per-IP rate limit keys on Caddy's address.
  3. Request bodies: Kestrel allows 1 MB everywhere except the profile routes, which carry an inline CV or avatar (16 MB). `deploy/Caddyfile` repeats those limits per route (16 MB for `/api/v1/me/profile` and the legacy `update-profile` call, 1 MB for everything else), so the proxy refuses an oversized body before the API reads it.
  4. `Cors:AllowedOrigins` is an empty list unless configured, so a same-origin deployment needs no CORS setting at all.
  5. The API keeps uploaded files (CVs, avatars) in a directory, `Storage__Path`; the database holds only their metadata. On one VPS that directory is part of what must be backed up and survive a redeploy.

## The owner's answers (2026-12-14)

| # | Question | Answer |
|---|---|---|
| 1 | Commercial or a non-commercial demo? | **Commercial.** |
| 2 | Domain name and who controls its DNS? | **None yet.** The owner expected to use the random name Vercel generates. That does not fit this decision; see "Domain". |
| 3 | Is running one VPS acceptable? | **Yes: one VPS with Caddy.** |
| 4 | Region that matters most? | **Vietnam.** |
| 5 | Per-PR previews a requirement? | **No.** A staging stack (`DEP-15`) covers pre-release checks. |
| 6 | Is the operator a business registered in Vietnam, or an individual? (`DEP-21`) | **An individual.** |
| 7 | SLA-backed cloud (about 600k VND a month) or a budget VPS? Is there a free tier? | **Budget; the owner asked whether a free tier exists.** No free tier fits production here; see "DEP-21 decision record". |
| 8 | Which domain? | **Not chosen; probably the name Vercel generates.** That name cannot be used with this decision (see "Domain"); it needs an answer before go-live. |
| 9 | Must mail go through a Vietnamese provider, or can it be a Gmail account as with PHPMailer? | **A Gmail account is wanted.** It works with the existing SMTP settings, with limits; see the record below. |

## Decision

| Question | Choice |
|---|---|
| **Host** | The project's own server: Caddy serves the Vite build and proxies the API (option A). No separate front-end host. |
| **Plan** | No front-end hosting plan and no per-seat fee. Because the product is commercial, no free static plan is relied on (Vercel Hobby would not be allowed; Vercel Pro would be a recurring fee for a second deploy target that option A does not need). A CDN may be put in front later without changing the layout. |
| **Region** | A VPS in Vietnam. A server outside Vietnam would turn the hosting itself into a cross-border transfer of personal data (see "Findings for DEP-21"), so Singapore is a last resort, not an equal option. The provider and data-centre are not chosen yet (`DEP-21`). |
| **Domain layout** | **One domain, one origin**: `https://<domain>/` is the SPA, `https://<domain>/api/*` is the API. No `api.` subdomain, no `*.vercel.app`-style URL. |
| **API routing** | Caddy: `/api/*` → `api:8080` (the API has no published port); `/server/index.php` → `api:8080/index.php` while the front end still uses the legacy contract (verified with Caddy 2.10.0 by `scripts/smoke-caddy.py`: the `rewrite` keeps the query string and the method); everything else → static files with `try_files {path} /index.html`; `/health/*` is not exposed publicly. |
| **Proxy image** | Stock `caddy:2.10.0` runs `deploy/Caddyfile` as is. The image in `deploy/caddy/` adds the pinned `caddy-ratelimit` module for a proxy-level limit on the sign-in routes; it is written and its recipe is checked statically, but it has not been built yet (`DEP-18`). Until it is, the API's own limit (SEC-06) is the only one. |
| **Front-end config** | `VITE_API_URL` unset (relative paths), `Cors:AllowedOrigins` unset, `ForwardedHeaders:Enabled=true` **with Caddy's network in `ForwardedHeaders:KnownNetworks`**, `DataProtection:KeysPath` and `Storage:Path` on persistent volumes. |
| **Caching** | Fingerprinted assets `Cache-Control: public, max-age=31536000, immutable`; `index.html` `no-cache`; API responses keep their own `no-store`. |
| **Body size** | As in fact 3: Caddy's limits match the API's per route, 16 MB only where a CV or avatar travels. |
| **Previews / staging** | No per-PR previews. A staging stack (`DEP-15`) with its own database, secrets and fake mail covers pre-release checks. `scripts/preview-guard.mjs` stays in `prebuild`; it only acts on a host that marks a build as a preview, so it costs nothing here. |

## Domain

The owner's first idea was the random `*.vercel.app` name. It cannot be used with this decision, for two reasons that do not depend on the plan:

1. That name belongs to a project hosted **on Vercel**. The owner does not control its DNS, so it cannot be pointed at the VPS, and Caddy could not obtain a certificate for it.
2. The dedicated mail sender (SPF, DKIM, DMARC; `NEW-07`, `NEW-24`, `docs/domain-dns-tls-mail.md`) needs DNS records on a domain the owner controls. A `*.vercel.app` name allows none, and registration, password-reset and contact e-mails would land in spam.

So a commercial JobHot on option A needs **a domain the owner registers** (a few dollars a year at any registrar; the name is the owner's choice). Until it exists:

- Build, test and stage with `SITE_ADDRESS=:80` (plain http, no certificate; Caddy accepts it, see `scripts/smoke-caddy.py`) or on the server's address. Leave `HSTS_VALUE` empty.
- If the owner would rather use Vercel's name after all, that reverses this ADR: UI on Vercel Pro, the `/api` proxy of `docs/vercel-api-proxy.md` (VER-03), and none of the mail, cookie or CORS problems solved by option A go away. `VER-03` to `VER-05` were parked for that case and are active again under the interim override at the top (2026-12-14).

## Findings for DEP-21 (researched 2026-12-14; these are inputs, not decisions)

Sources are provider pages, resellers' comparison blogs and law-firm or compliance write-ups, not the Official Gazette and not a lawyer. Prices are list prices in VND a month for about 2 vCPU / 4 GB, as printed on those pages in 2025–2026; nothing was bought or tested.

**What the law means for the choices**

- **Rules in force.** Law 91/2025/QH15 and Decree 356/2025/ND-CP replaced Decree 13/2023/ND-CP on 2026-01-01.
- **Server location.** Per those write-ups, sending personal data out of Vietnam needs a transfer impact assessment filed with the Ministry of Public Security's A05 department within 60 days, with a few exemptions, and an unlawful transfer can be fined up to 5% of the previous year's revenue. A VPS in Vietnam avoids that for the server itself.
- **The e-mail sender counts too.** Registration, reset and notification mail carry names and addresses. A mail provider outside Vietnam would be a transfer to assess; a Vietnamese SMTP provider (or the VPS provider's relay) would not. `Privacy.tsx` says only that infrastructure and e-mail providers "process data on our instructions", not where.
- **Data localisation.** Decree 53/2022 requires domestic enterprises (registered in Vietnam) to store users' personal data in Vietnam. A 2022 law-firm analysis called its scope for domestic enterprises unclear; check that it has not changed. Whether the operator is a Vietnamese-registered business decides which side of this JobHot is on.
- **Paperwork and duties.** The write-ups list a processing impact assessment dossier, 72-hour breach notification and, for small enterprises and start-ups, a five-year grace period on the dossier duties unless the business processes personal data as a service, handles sensitive data or has 100,000 or more data subjects. Whether a job board holding CVs falls under that exception is a question for a lawyer. The draft procedure is `docs/runbook-breach.md` (`NEW-147`); its legal points are unconfirmed until the lawyer answers.

**Providers (a shortlist to price, not a ranking; SLAs are the providers' own claims)**

| Kind | Examples | Seen price, 2 vCPU / 4 GB | Notes |
|---|---|---|---|
| Cloud with an SLA | FPT Cloud, Viettel Cloud, CMC Cloud, VNPT Cloud, GreenNode (formerly VNG Cloud) | about 300k to 900k (FPT about 600k, Viettel 600k to 900k) | SLAs of 99.99% (Viettel Start Cloud 99.999%) claimed; S3-compatible object storage; Vietnamese support; company invoices |
| Budget VPS | InterData, VPSMMO, Muavpsgiare, Bizmac, others | about 75k to 420k (InterData AMD 420k) | KVM with root; mostly no SLA stated; prices drop with 12-month terms |

Pick by this checklist, not by price alone: a real KVM VM with root (the stack is Docker Compose), a fixed IPv4 with reverse DNS, a data centre in Vietnam in the contract, DDoS protection, snapshots, resize without reinstall, e-invoices for a Vietnamese company, and a clear policy on outbound port 25 (use the submission port of the mail provider).

**Off-server backups (`DEP-07`):** put them at a different Vietnamese provider than the server. S3-compatible storage seen: GreenNode vStorage from about 530 VND/GB a month (its own blog), Vietnix S3 plans. The upload directory is part of the backup, not only the database.

**Domain:** `.vn` (individuals and organisations), `.com.vn` / `.biz.vn` (business use, which usually needs proof of business registration; confirm with the registrar) or `.com` (no restriction). A press report says that for registrations from 2027-01-01 to 2030-12-31 eligible registered businesses get `biz.vn` and `id.vn` names free for three years; verify with a registrar. Availability and the trademark position of the name "JobHot" can only be checked by the owner at a registrar.

**Recommended defaults** (the owner's answers 6 to 9 replace the SLA tier, the Vietnamese mail provider and the registered-business `.vn` with the budget tier, a Gmail starter sender and a domain still to choose; see "DEP-21 decision record"): a Vietnamese cloud provider with an SLA; 2 vCPU / 4 GB / 50 GB NVMe, resized later; Docker on Ubuntu LTS; backups to another Vietnamese provider's S3 storage; mail through a Vietnamese SMTP provider; a `.vn` domain at a Vietnamese registrar.

## DEP-21 decision record (2026-12-14)

What the owner's answers 6 to 9 settle, what stays open, and what each choice costs. Sources are the pages named in the text, read on 2026-12-14; none of it is legal advice.

| Item | Decision | Status |
|---|---|---|
| **Operator** | An individual. | Decided. It matters in three places: the Decree 356 small-business grace is described for micro-enterprises, household businesses and start-ups, so **do not assume it covers an individual**; `.com.vn` / `.biz.vn` usually need a business registration; and a job board may count as an employment service (next section). |
| **Budget and tier** | A budget Vietnamese VPS, not the SLA tier. Seen list prices: about 75k to 420k VND a month for 2 vCPU / 4 GB (InterData AMD 420k). The stack's own estimate is 2 vCPU / 4 GB / 40 to 50 GB NVMe (`docs/capacity.md`, an estimate, not a measurement); below 2 GB of RAM is not advised. Resize later without reinstalling. | Decided. |
| **Free tier** | **None for production.** Searched 2026-12-14: no free VPS with a Vietnamese data centre was found. The one Vietnamese trial found (GreenNode/VNG Cloud, 3.5 million VND of vServer and vStorage) is for **companies only** and lasts 14 days. Oracle's Always Free VMs (up to 2 vCPU AMD micro with 1 GB RAM each, or Arm with 2 OCPU / 12 GB in total, 10 TB outbound a month) are free for good but: need a credit card (prepaid and virtual cards are refused), have no SLA or support, may be reclaimed when idle for 7 days, must run in the tenancy's home region, and the pages read do not say whether commercial use is allowed or whether a Vietnamese or Singapore region is offered. | Free tiers are fine for **development and staging with fake data only**. Real CVs go on the Vietnamese budget VPS (answer 7's reason: a server outside Vietnam turns hosting into a cross-border transfer). |
| **Provider and location** | A Vietnamese KVM provider with a data centre in Vietnam written into the contract, picked by the owner at checkout with the checklist in "Findings for DEP-21" (real KVM with root, fixed IPv4 with reverse DNS, DDoS protection, snapshots, outbound port 587 open, resize). Not bought or tested from here; the ADR names no provider because none was verified. | **Open: the owner names it.** Then add it here. |
| **Backups** | Nightly dump plus the `Storage__Path` directory to S3-compatible storage at a **different** Vietnamese provider (`DEP-07`). | Decided in principle; provider open. |
| **Domain** | Not chosen. The owner's likely pick, the `*.vercel.app` name, cannot point at the VPS, so Caddy cannot get a certificate for it (see "Domain"). Using it anyway reverses this ADR: UI on Vercel Pro (Hobby forbids commercial use) and an `/api` proxy through Vercel, so every request body, CVs included, would pass through Vercel's servers, which are not in Vietnam. With Gmail as the sender (below) **no SPF/DKIM records are needed any more**, so the domain is only for the address and the certificate and any cheap one will do: `.com` (no restriction) or `.vn` (open to individuals according to the findings; check price and rules at a Vietnamese registrar). Check availability and the name "JobHot" for trademark conflicts at the registrar. | **Open: blocks go-live (`DEP-11`).** |
| **Mail** | A Gmail account through the existing SMTP code: `smtp.gmail.com`, port 587, `EnableSsl=true`, the account's address as user and as `FromAddress`, a 16-character **app password** (needs 2-step verification on the account). Make a **new account used only for JobHot**, not a personal mailbox. Setup in `docs/domain-dns-tls-mail.md` section 4.5. | Allowed as a **starter sender**. Limits and costs below. |

**Gmail as the sender: what to know.** (1) A free Gmail account may send to about 500 recipients a day (To, CC and BCC all count); reset codes and notifications stop when the day's cap is hit, and the in-process queue does not retry after a restart (`docs/capacity.md`). SMTP via Gmail is described by its documentation as suited to low volume and occasional alerts, not to high-frequency application mail. (2) The `From` address is the Gmail address, so SPF and DKIM pass for `gmail.com` without any DNS work, but the sender shows as a Gmail address, not as JobHot. (3) Google is outside Vietnam, so under the findings above each mail with a name and address is a cross-border transfer to assess, and `src/pages/Privacy.tsx` must say that mail goes through Google (`NEW-146`). (4) `docs/domain-dns-tls-mail.md` and `NEW-07` ask for a dedicated sender on the project's own domain; that stays the target once there is a domain and real volume, and switching is only a change of the five `Email__Smtp__*` values.

**Is a job board an "employment service" for an individual?** Open, for a Vietnamese lawyer (`NEW-145`). Decree 23/2021/ND-CP (read in an English translation on 2026-12-14) lists, for employment service **enterprises**, introducing jobs to employees, recruiting at an employer's request and supplying labour, and requires a licence with premises and a deposit of VND 300,000,000. The page read does not say whether an individual can hold a licence, and it does not say whether a site where employers post jobs and seekers apply is such a service. If it is, an individual cannot launch it as it stands. Settle this before spending money on the domain and the server.

## Alternatives rejected

- **Vercel (Hobby or Pro).** Good developer experience and per-PR previews, but Hobby is not allowed for a commercial product and Pro is per seat. It also adds a second deploy target plus either CORS and cookie-domain work (SEC-27) or a `/api` rewrite whose extra hop, bandwidth accounting, timeouts and body-size limits could break CV uploads and hide client IPs (VER-02/03). If chosen anyway, the `/api` proxy is configured in `vercel.ts` (VER-03, the old `vercel.json` was replaced) and described in `docs/vercel-api-proxy.md`. The split-domain variant (UI on `example.com`, API on `api.example.com`) is in `docs/custom-domain.md`, with a build guard (`scripts/site-guard.mjs`).
- **Cloudflare Pages / Netlify.** Cheap static hosting with previews, but the same split-origin cost. Read their current commercial terms before choosing either.
- **Hybrid (C).** Keeps option A's server and adds a CDN for static files: the likely first scaling step (`docs/capacity.md` step 6), not a starting point.

## Consequences

- `DEP-17` is delivered as the front-end block of `deploy/Caddyfile` (SPA fallback, `/api/*` and legacy `/server/index.php` routing, cache headers, per-route body limits, `/health/*` hidden), checked against a real Caddy by `python3 scripts/smoke-caddy.py`; `DEP-04` adds HSTS, a real CSP and rate limits to the same file, and `docs/deploy.md` documents the whole route from an empty server to a running site (`DEP-13`; `docs/domain-dns-tls-mail.md` and `docs/runbook-go-05.md` hold the detail for the domain and the go-live checks). No `_redirects` or `wrangler` file is needed. `VER-02` to `VER-05`, and the Vercel checks `VER-01`/`VER-02` in `TEST.md`, apply only if this decision is reversed.
- Deep links such as `/jobs/12` survive a refresh because of the SPA fallback; test it in the post-deploy smoke test (`DEP-14`).
- Per-IP limits are meaningless behind the proxy unless `ForwardedHeaders:KnownNetworks` (or `KnownProxies`) names it. Do not go live before the production setting is made.
- The legacy `/server/index.php` route in the proxy is temporary and goes away with `NEW-134` and the PHP decommission.
- The operator owns OS patching, TLS renewal (Caddy), monitoring and **backups of both the database and the upload directory** (`DEP-07`, `DEP-10`, `DEP-12`, `DEP-13`); losing `Storage__Path` loses every uploaded CV.
- A commercial service in Vietnam handles personal data (names, e-mail, CVs). The rules are the Personal Data Protection Law 91/2025/QH15 and Decree 356/2025/ND-CP, in force since 2026-01-01 (Decree 13/2023/ND-CP is replaced). `src/pages/Privacy.tsx` already cites them. What follows for the server, the mail sender and the paperwork is in "Findings for DEP-21"; none of it is legal advice, and a Vietnamese lawyer should read it before go-live.
- Still open, tracked in `TODO.md`: the domain (`DEP-11`, `DEP-21`), the provider's name (`DEP-21`), whether an individual may run a job board (`NEW-145`) and the privacy text for the mail provider (`NEW-146`). When they are decided, add them to the decision record above.
