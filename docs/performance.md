# Core Web Vitals on a mid-range phone (UI-17)

Targets: **LCP < 2.5 s, CLS < 0.1, INP < 200 ms**, on a mid-range phone on a slow mobile connection.

## 1. How it is measured

`python3 scripts/vitals-check.py` (`make vitals`, about 2 minutes; needs `npm run build`, Playwright and Chromium) opens the built app against a stub API in headless Chromium with:

- a 360 x 800 viewport at 2x, touch, a mobile user agent;
- **CPU throttled 4x** and the network set to Lighthouse's "slow 4G" (1.6 Mbit/s down, 150 ms round trip), applied to every request, the API included;
- a cold cache on every run, assets gzip-compressed as Caddy serves them, the API answering after 120 ms, logos as 256 px JPEGs.

For `/`, `/jobs` and `/jobs/1` it loads the page three times and reports the median **LCP** (and which element it was), the worst **CLS** (largest session window, as the `web-vitals` library defines it) and the bytes that had to arrive; then it taps and types (the route's own interactions) and reports the worst **INP** from the Event Timing API. It fails when a route is over a limit, or when it cannot find enough controls to measure INP. `VITALS_VERBOSE=1` prints each shift with the element that moved and the request waterfall; `VITALS_JOBS=300` simulates a bigger site; `VITALS_JSON=file` saves the numbers.

**What this does not prove.** The throttling slows _this machine's_ CPU by a factor; it is not calibrated to a real phone (Lighthouse calibrates against a Moto G Power; this does not). Treat the numbers as a regression test and a before/after comparison. A real mid-range phone on a real connection is the final word (TEST.md, UI-17).

## 2. Before and after (2026-12-17, 12 jobs, 3 runs each)

| Route | LCP before | LCP after | CLS before | CLS after | INP after |
|---|---|---|---|---|---|
| `/` | 1832 ms | 1572 ms | 0.006 | 0.006 | 40 ms |
| `/jobs` | **2536 ms** (over) | 2324 ms | 0.015 | 0.015 | 88 ms |
| `/jobs/1` | 2012 ms | 1908 ms | **0.111** (over) | 0.000 | 72 ms |

JavaScript for the first screen: 110 KB gzip in one file before, 80 KB in two files after (60 KB framework + 20 KB app).

## 3. What changed

- **Only the entry pages are in the first download.** The landing page, the job list and sign-in stay in the main bundle; the other 13 pages (job detail, register, account, saved, applications, the employer and admin dashboards, contact, about, privacy, terms, companies, forgot-password) are lazy chunks, fetched when the route opens. A visitor reading the job list no longer downloads the dashboards. The loading fallback is a screen high (below).
- **The framework has its own file** (`vendor`, via `manualChunks`): a release that changes only application code keeps it in the browser cache, so a returning visitor re-downloads about 20 KB instead of 80 KB.
- **The footer no longer jumps** (CLS 0.111 to 0). The job-detail page showed a short skeleton, so the footer sat in the first screen and was pushed down when the real text arrived: the biggest layout shift measured. The skeleton and the route fallback are now `min-h-svh`, so the footer starts below the first screen and the content replacing the skeleton moves nothing the reader can see. (`VITALS_VERBOSE=1` shows the shifting element, which is how it was found.)
- **The landing page asks for six jobs, not all of them.** It used to read the entire job set page by page and keep three; it makes one small request now (`fetchLatestJobs`), so its load time no longer grows with the number of jobs. At 300 jobs it measured 1604 ms, the same as with 12.
- **Images.** Avatars and logos are `loading="lazy" decoding="async"` and sit in boxes of fixed size (no shift when they arrive). The registration form resizes the picked picture to at most 256 px (it was 400): about a third fewer bytes for a picture shown at 44 to 80 px.
- Already in place and checked: self-hosted fonts with `font-display: swap` and only four preloaded files, no web-font service, no render-blocking script, immutable caching of hashed assets.

## 4. The limit you must know about: `/jobs` grows with the number of jobs

`/jobs` filters, sorts and groups in the browser, so it reads the **whole** job set, 100 at a time, before it shows anything. Measured with the same phone profile and 300 jobs: **LCP 4268 ms** (over the limit), 633 KB downloaded before the first card. At 12 jobs it is 2.3 s, so the margin today is thin, and it shrinks with every job added. The fix is server-side paging, search and sorting with numbered pages: that is `FEAT-07` in TODO.md (it has been noted there with this measurement). UI-17 is met for the data volume of today; it is not met for a large site until FEAT-07.

## 5. Logos: what is and is not optimised

Pictures uploaded from now on are resized in the browser to 256 px JPEG at registration. Pictures already stored (up to 400 px) and logos given as an outside https address are served as they are. Resizing on the server needs an image library; the machine that wrote this could not reach NuGet, so it is not done. When it is possible, the API should store a 128 px and a 256 px copy and serve the small one to the cards.

## 6. Not done

- **Starting the job request before the page code runs** (a preload of `/api/v1/jobs`, or a request from the entry script): saves about one render on `/jobs`; skipped because it must match the page's exact request and is brittle.
- **Hover/tap states and long lists** are not in the INP measurement (INP is the slowest of 2 to 10 interactions per route).
- **CI gate.** The `vitals` job in CI runs the measurement and uploads `vitals.json`, but is marked `continue-on-error`: a shared runner's CPU varies by more than the `/jobs` margin. Make it blocking after a few stable runs.
- **A real phone.** See TEST.md.
