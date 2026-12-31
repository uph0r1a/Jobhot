# ADR 0007 — SEO: how crawlers and link previews get per-job HTML (VER-06)

Status: **proposed (2026-12-06); phases 1–4 built (2026-12-27; phase 4 with the placeholder logo), per-job cards not built.** See the changes at the end. It replaces the open-ended "consider SSR/prerender" in `FEAT-23` and `EDGE-26` with ordered work items, and it holds whichever host is chosen (`ADR-frontend-host.md`: Caddy on our own server by default, Vercel or another static host as the alternative).

## Problem

The front end is a static Vite single-page app. Every URL, `/jobs/12` included, returns the same empty shell (`<div id="root">`, one `<title>`, one description). Three audiences read that shell:

1. **Google and Bing** run JavaScript, so they can index a rendered page, but later and less reliably than plain HTML, and only if the page sets its own title, description and canonical.
2. **Link-preview bots** (Facebook, Zalo, Messenger, Slack, LinkedIn, Telegram) do **not** run JavaScript. In Vietnam a job is mostly shared by Zalo or Facebook, so today every shared job shows the same generic card. This is the sharpest cost and the first thing to fix.
3. **Crawlers without JavaScript and screen-reader or no-JS users** see nothing (`EDGE-26`).

No static host fixes this: the HTML for `/jobs/12` has to be generated from live data, because jobs appear, close and expire every day. A build-time snapshot of the job list is stale within hours.

## Options considered

| Option | Verdict |
|---|---|
| **A. Client-side metadata only** (title, description, canonical, JSON-LD set from React after load) | Cheap and worth doing, **not enough**: link-preview bots never see it. Phase 1. |
| **B. Build-time prerender of the fixed public pages** (`/`, `/jobs`, `/companies`, `/about`, `/contact`) with headless Chromium | Good for the pages that do not depend on live data. Never for job pages. Phase 2. |
| **C. Server-rendered job pages from the .NET API** for crawlers: `GET /seo/jobs/{id}` returns a small HTML document (title, description, canonical, Open Graph, `JobPosting` JSON-LD, the readable job text); the web server sends bot requests for `/jobs/{id}` there and everyone else gets the SPA | **Chosen for job pages.** Host-independent (see below), no Node server, reuses the data and rules the API already has. Phase 3. |
| **D. Full SSR of the React app** (Node runtime beside the .NET API, or moving to a framework) | Rejected for now: a second runtime to deploy and monitor, hydration mismatches, and it rebuilds every page to fix the pages crawlers care about. Revisit only if Search Console shows job pages are not being indexed from option A + C after four weeks. |
| **E. A hosted prerender service** (Prerender.io-style) | Rejected: a third party in the request path, a monthly fee, and a data-sharing question for a site holding job and company data. |

Google describes bot-only rendering as a workaround rather than a goal, and it is acceptable when the bot gets **the same content a visitor sees**. The rule for option C: the HTML shows exactly the job fields the SPA shows (title, company, location, salary, description, requirements), never extra keywords, and a human who opens the same URL gets the SPA. That is dynamic rendering, not cloaking.

## Decision: A + B + C in four phases

### Phase 1 — metadata and crawler rules (small, no server work)
- A `useDocumentMeta` hook next to `useDocumentTitle`: title, description, canonical (absolute, from `SITE_URL`), Open Graph and Twitter tags, `robots`. Every public page uses it; `/login`, `/register`, `/forgot-password`, `/saved`, `/applications`, `/account`, `/employer`, `/admin` set `noindex`.
- `robots.txt` (`NEW-41`): block `/api/`, `/server/` and the private routes, name the sitemap. Caddy adds `X-Robots-Tag: noindex` for `/api/*` so the API is never indexed even if linked.
- `JobPosting` JSON-LD on the job detail page for Google, built from the data the page already loaded.

### Phase 2 — prerender the fixed pages
- A build step (`scripts/prerender.ts`, run after `vite build`) opens the built site in headless Chromium (already used for `scripts/glass-check.py`), waits for the page to settle with the API stubbed to fixed demo-free fixtures, and writes `dist/<route>/index.html` for the five fixed routes. Dynamic data stays out of the snapshot (the list areas render their loading state; the SPA fills them in).
- The host serves a real file for those routes; every other route falls back to the shell as today. A test fails the build if a prerendered file is missing or contains private data.

### Phase 3 — server-rendered job pages (the main work, .NET)
- `GET /seo/jobs/{id}`: status rules below, HTML built with explicit HTML encoding, JSON-LD built with the JSON serializer (never string concatenation), `Cache-Control: public, max-age=300` plus an `ETag`, and the existing rate limiter. The page links to the same canonical URL the SPA uses and carries a visible, plain "open in the app" link.
- `GET /sitemap.xml`: a sitemap index on the API: `/sitemap-pages.xml` (fixed routes) and `/sitemap-jobs.xml` (active, unexpired jobs, `lastmod` from the job, capped at 50 000 URLs per file). Cached for ten minutes; `robots.txt` names the index.
- **Routing, per host.** The only requirement is "for a bot user agent, `/jobs/<digits>` and `/sitemap*.xml` go to the API".
  - Caddy (default host): a header-regexp matcher on `User-Agent` in `deploy/Caddyfile` sends those paths to `api:8080`; the check goes next to the existing `/api/*` block and is tested with the same real-Caddy harness as DEP-17.
  - Vercel or another host with conditional rewrites: a `rewrites` entry with a `has: [{ "type": "header", "key": "user-agent", … }]` condition to the API's public URL (see `docs/vercel-api-proxy.md`). A host with no conditional routing falls back to phases 1–2 and loses link previews only.
- **Bot list**: Googlebot, Bingbot, facebookexternalhit, Facebot, Zalo (`ZaloBot`, `Zalo`), `Twitterbot`, `LinkedInBot`, `Slackbot`, `TelegramBot`, `WhatsApp`, `Applebot`. Kept in one place (a Caddy snippet; a constant for the Vercel config) and covered by a test that every name still matches.
- **Status codes** (the point of doing this on the server): job `active` and not past its deadline → 200 with `JobPosting`; `closed` or past its deadline → **410 Gone** (Google drops it faster than a soft 404; people still get the SPA's own "closed" page because only bots are routed here); `pending` or unknown or deleted → **404**. Deadline rules follow `NEW-77`.
- **Safety**: every job field is user-written, so encoding is the whole security story. The tests include a job whose description contains `</script><script>alert(1)</script>`, quotes, `&`, `<`, and a 100 KB description (truncated for the meta description at about 160 characters and for the body at the same cap the SPA uses).

### Phase 4 — link-preview image
- First a single branded `og:image` (needs the final logo: `DES-01`), 1200×630, in `public/`.
- Later, a per-job card (company logo, title, salary) rendered by the API and cached; only if sharing turns out to matter, since it needs an image library.

## Not doing, on purpose
- No user-agent-specific *content*, only the same content in a different wrapper.
- No SSR framework migration (option D) and no third-party prerender service (option E).
- No indexing of employer or admin pages, candidate data or anything behind a login.

## Depends on
`DEP-11` (the final domain gives the absolute canonical and sitemap URLs: `SITE_URL`), `NEW-77` (deadline/expiry rule for `validThrough` and the 410), `DES-01` (logo for `og:image`), `DEP-17` (the Caddyfile this extends), `DEP-14` (post-deploy smoke test gets two checks: a bot request to a real job returns its title; a bot request to a closed job returns 410).

## How we will know it works
- Before launch: `curl -A "facebookexternalhit/1.1" https://<domain>/jobs/<id>` shows that job's title, `og:title`, `og:description` and JSON-LD; the same URL with a browser user agent returns the SPA shell; Google's Rich Results Test accepts the JSON-LD; Facebook's Sharing Debugger and Zalo's link preview show the right card.
- After launch: submit `/sitemap.xml` in Search Console; track indexed job pages against submitted ones weekly. If fewer than about 70% are indexed after four weeks while the sitemap and JSON-LD validate, reopen option D.

## Work items
`FEAT-23` is split into: `FEAT-32` (phase 1), `FEAT-33` (phase 2), `FEAT-34` (phase 3 API), `FEAT-35` (phase 3 routing and bot list). `NEW-41` is phase 1's `robots.txt` part and `EDGE-26` is closed by phases 2 and 3. Phase 4 stays inside `FEAT-23` until the logo exists.

## Change 2026-12-26 (FEAT-32)
`robots.txt` does not block `/api/`: crawlers that run JavaScript fetch job data from it, so blocking it would leave rendered job pages empty. `X-Robots-Tag: noindex` keeps API answers out of results. The `Sitemap:` line ships with FEAT-34.

## Change 2026-12-27 (FEAT-33, 34, 35)
- Prerender uses React's server renderer, not headless Chromium, so Docker and Vercel builds can run it. The content sits in `<noscript>`: painted for everyone, the landing page's LCP went from about 1.9 s to 2.5 s. The empty shell is `app-shell.html`.
- Job addresses are `/viec-lam/<slug>-<id>` as well as `/jobs/<id>`; both are routed.
- Bare `Zalo` is not in the bot list: Zalo's in-app browser sends it. `ZaloBot` still has to be confirmed from a server log.
- `/sitemap*.xml` goes to the API for every visitor, so it can be checked in a browser.
- The absolute address is `Email:Smtp:SiteUrl` in the API and `VITE_SITE_URL` in the web build.
