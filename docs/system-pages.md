# System pages (UI-14)

Privacy and terms already existed (`/privacy`, `/terms`, SEC-20). UI-14 adds the pages for "something is not as expected" and the privacy notice. All of them share one frame, `components/ui/SystemPage.tsx`: a large code, a plain sentence, the way out.

| Page | When | Where | Notes |
|---|---|---|---|
| **404** | an address that no route knows | `pages/NotFound.tsx`, the `*` route inside the public layout | before, every unknown address silently redirected to `/`. `noindex`. |
| **403** | signed in, but the role may not open the page (an employer on `/admin`) | `pages/Forbidden.tsx`, rendered by `routes/PrivateRoute.tsx` | before, a silent redirect. Not signed in still goes to the login page. |
| **500** | a page threw while rendering, or its code could not be downloaded | `components/system/ErrorBoundary.tsx`, around all routes | forgets the error when the visitor navigates. After a new deploy an old tab cannot fetch the renamed chunk: that case says "Đã có phiên bản mới" and offers a reload instead of "Đã xảy ra lỗi". |
| **503 maintenance** | any API call answers 503 | `lib/maintenance.ts`, `components/system/MaintenanceGate.tsx` | the screen replaces the app, asks the API again every 30 s and when "Thử lại" is pressed, and hands the app back when the API answers. Separate from the proxy's static page `deploy/maintenance.html` (DEP-10), which serves a fresh visitor while maintenance mode is on. |
| **Privacy notice** | first visit; "Cài đặt riêng tư" in the footer reopens it | `components/system/ConsentBanner.tsx`, `lib/consent.ts` | see below |

## The privacy notice

JobHot sets no tracking or advertising cookies and loads no third-party script. The login session and the theme are strictly necessary and need no consent. The one optional thing is the **browser error report** (DEP-22): when the visitor allows it, an uncaught error goes to our own API. It is **off until the visitor says yes**: `reportError()` returns at once unless `diagnosticsAllowed()`.

- Two buttons of equal weight, "Chỉ dùng phần cần thiết" and "Cho phép báo cáo lỗi"; no dark pattern, no blocking overlay, no focus taken.
- The choice is kept in `localStorage` (`jobhot.consent`: version, yes/no, date). Raise `CONSENT_VERSION` when the purposes change and everybody is asked again.
- `/privacy` lists the report and the key, in the "what we store" section.
- If a third-party tool is ever added (analytics, a map, a font host), it must be gated on the same store, and the banner needs a third choice.

## A real 404 status

A single-page app answers every address with `index.html`, so an unknown address would be a 200 that merely draws a 404 page. The hosts therefore know the routes (the list is `src/routes/paths.ts`; `scripts/client-paths.test.mjs` fails when it, `routes/index.tsx`, `vercel.ts` and the Caddyfile disagree):

- **Client routes** (`/`, `/jobs`, `/jobs/12`, with or without a trailing slash): `index.html`, status 200.
- **Real files** (`favicon.ico`, `robots.txt`, `manifest.json`, `/assets/*`): as they are. A missing `/assets/*` file is a plain 404, never HTML (a stale deploy must not answer a script URL with a page).
- **Anything else:** `404.html` with status **404**. `404.html` is `index.html` copied by the build (`notFoundShell` in `vite.config.ts`), so the page has the same scripts and styles and its router draws the 404 page; `noindex` is set by the page.
- **Vercel:** `vercel.ts`, a client-route pattern, then a final route `status: 404` to `/404.html`.
- **Caddy (VPS, web image):** an `@client` regex matcher rewrites to `index.html`; `handle_errors` serves `404.html` for a 404 on a page address, and leaves `/api/*`, `/assets/*` and `/server/*` errors as plain errors.

`/jobs/99999` (a job that does not exist) is a client route: the page loads with status 200 and shows its own "job not found" message, because only the API knows whether the job exists.

## Checks

- `scripts/vercel-config.test.mjs` and `scripts/client-paths.test.mjs`: the Vercel routes give 404 to unknown addresses and 200 to every client route; the four route lists agree. `python3 scripts/smoke-caddy.py` (needs the caddy binary, so CI or your machine) checks the real statuses.
- `src/components/system/System.test.tsx` (16): each page, the boundary reset, chunk-failure wording, maintenance recovery by timer and by button, every banner path, damaged stored values; `src/lib/errorReporting.test.ts`: nothing is sent before consent.
- `python3 scripts/a11y-check.py`: axe in both themes, keyboard walk and ring contrast on the 404 and 403 pages, and the banner, maintenance and 500 pages (driven by intercepting the network), at desktop and phone width.
- `python3 scripts/responsive-check.py`: the same pages at 360 / 768 / 1024 / 1440 px.
- `tests/visual`: `system-page` in the component gallery.
- Every other browser script starts from "banner already answered" (`CONSENT_INIT` in `scripts/dark-check.py`).

## Found while writing it

The test "job seeker" session used the role `job_seeker`; the real role is `user`. `/saved`, `/account` and `/applications` had therefore been redirected to `/` in the dark-theme, UI-16 and UI-15 runs and never scanned. Fixed, and the three pages now pass (one real finding: the calendar button inside the date input had no focus ring; `Xem tin` was too small).

## Owner checks (`TEST.md`)

1. Deployed site: open a made-up address, the 404 page appears with the header; open `/admin` signed in as a seeker: 403.
2. `make maintenance ENV=staging MODE=on`, then with a page already open click something: the maintenance screen appears; `MODE=off`: it returns within 30 s.
3. Deploy a new build and use an old tab to open a page it has not loaded yet: "Đã có phiên bản mới", reload fixes it.
4. First visit in a private window: the banner shows; choose "Chỉ dùng phần cần thiết", force an error: nothing reaches the tracker. Choose "Cho phép báo cáo lỗi", force an error: it does.
5. `curl -I https://<site>/nope` answers `404`, `curl -I https://<site>/jobs` answers `200`, `curl -I https://<site>/assets/nope.js` answers `404` with no HTML. Run on both Vercel and the Caddy proxy.
