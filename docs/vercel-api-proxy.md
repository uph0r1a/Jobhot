# Vercel: proxying `/api` so the SPA and the API share one origin (VER-03)

Relevant while the front end is hosted on Vercel: the owner chose to stay on Vercel for now (interim override in `docs/decisions/ADR-frontend-host.md`, 2026-12-14); the long-term target for a commercial launch is one VPS with Caddy. The API and MariaDB still run on a server of their own. With the proxy the browser only ever talks to the Vercel domain, so there is no cross-origin request and no CORS to configure.

Status: the configuration, the build guard and their tests are in the repo. **Nothing has been deployed to Vercel from here**, so every behaviour below that depends on Vercel itself is marked `[verify]` and must be checked on a real preview deploy.

## How it works

`vercel.ts` (the project's Vercel config; there is no `vercel.json`) has one proxy route, `/api/*`. It forwards to `$API_ORIGIN` and sets a request header `x-origin-secret` to `$ORIGIN_SECRET`. Both are placeholders that Vercel's routing layer fills in from the project's environment variables of the deployment's scope, so no address or secret is committed and Preview can point at the staging API. Each proxy route also sets `respectOriginCacheControl: false`, so Vercel's CDN never caches a proxied answer.

**Why a `routes`-only `vercel.ts`:** Vercel rejects a `vercel.json` that has `routes` together with `rewrites`, `redirects`, `headers`, `cleanUrls` or `trailingSlash` ("invalid_mixed_routes", listed in Vercel's error documentation; the `@vercel/config` package says the same in its own source). The first version of this proxy used `routes` for the proxy and `rewrites`/`headers` for the SPA fallback and caching, so the first deploy would have failed (it also wrote the origin as `${API_ORIGIN}`, while Vercel's own helper uses the `$API_ORIGIN` form). The fix is one `routes` list: the two proxies (written out in the shape the `rewrite` helper of `@vercel/config` emits, with the `env` and `transforms` Vercel expects; the package itself is not a dependency because its current release pulls in a high-severity `path-to-regexp` and would fail the `npm audit` gate), then a `/assets/*` cache rule, `handle: filesystem` (real files win) and the SPA fallback to `/index.html`. `scripts/vercel-config.test.ts` models those phases and fails if `rewrites`/`headers` or a `vercel.json` ever reappear. **Not provable offline:** that Vercel accepts the compiled config and fills the placeholders; check it on the first preview deploy.

| Variable | Where | Value |
|---|---|---|
| `API_ORIGIN` | Vercel project settings, per environment | https origin of the API, no path, no trailing slash. Preview scope = the **staging** API (DEP-15) |
| `ORIGIN_SECRET` | same | 32+ random characters (`openssl rand -hex 32`); a different one per environment; never a `VITE_` name |
| `VITE_API_BASE` | same | Leave **unset** (the default `/api/v1` is relative, so the browser stays on the same origin) |

Guards that run in `npm run build` (the `prebuild` step):

- `scripts/vercel-proxy-guard.ts`: on a Vercel build (`VERCEL=1`) fails unless `API_ORIGIN` is a clean https origin (no path, no credentials, not localhost/private) and `ORIGIN_SECRET` has 32+ characters. This matters because Vercel leaves an unset `${VAR}` as literal text, which would proxy to nowhere without any error.
- `scripts/preview-guard.ts` (VER-05): in a preview build, `API_ORIGIN` must not be a production origin. Relative `VITE_API_*` are accepted when `API_ORIGIN` is set.

`vercel.ts` also keeps `/api/*` and `/server/*` out of the shell cache-control rule (so the API's own `Cache-Control: no-store` is not overwritten) and turns off CDN caching of the proxied answers (`respectOriginCacheControl: false`).

## The trade-offs, one by one

| Concern | What we know | What to do |
|---|---|---|
| Extra network hop | Every API call goes browser → Vercel edge → API. Adds the edge-to-origin latency to each call. | Put the API in a region near Vercel's function region; measure on a preview (`curl -w '%{time_total}'` direct vs. through the proxy). `[verify]` |
| Bandwidth | Proxied traffic counts toward Vercel's data transfer (request and response size). Hobby has an allowance (100 GB at the time of reading); Pro more, then metered. Check the current plan page. | CV and avatar uploads are the heavy part: a CV upload can be up to 5 MB (`backend/README.md`). Estimate monthly volume with `docs/capacity.md` before relying on it. |
| Timeout | Vercel documents a 120 s limit for requests proxied by an external rewrite. | Every current endpoint is far below it. Keep it that way (no long polling, no report generation in a request). |
| Body size on uploads | **The maximum request body for a proxied external rewrite was not found in the Vercel documentation read for this work.** The 4.5 MB limit people quote belongs to Vercel Functions, not obviously to rewrites. | `[verify]` On a preview, upload a 5 MB CV through a proxied `PUT /api/v1/me/cv` (the request is just over 5 MB; 4.5 MB would not be enough). If the proxy rejects it, either shrink uploads (client-side image/CV size limits, QOL) or send **only** the upload calls straight to the API origin with CORS enabled for that one origin, which gives up "no CORS" for those calls. |
| The API sees Vercel's address | Vercel sends `x-forwarded-for` (the visitor), `x-real-ip`, `x-forwarded-host`, `x-forwarded-proto`, but the TCP peer the API sees is a Vercel egress address, and those addresses are not a fixed list. | Do **not** trust `X-Forwarded-For` by IP range. The API must trust it only on requests that carry the correct `x-origin-secret`. That is what the API does since `NEW-135` (2026-12-05): see "What the API does" below. |
| Cache | Since 2026-04-06 new projects honour the upstream `Cache-Control` on external rewrites. | Handled: the opt-out header above, plus the API sends `no-store` (`SecurityHeaders.cs`). `[verify]` with two identical authenticated GETs from different users on a preview. |

## What the API does (NEW-135)

Set these on the API (environment variables; `__` is the .NET section separator). The API refuses to start, with a message that names the problem, if any of them is invalid.

| Setting | Value |
|---|---|
| `ForwardedHeaders__Enabled` | `true` |
| `ForwardedHeaders__OriginSecret` | the same value as `ORIGIN_SECRET` on Vercel: 32+ characters, a different one per environment (shorter is refused at start-up) |
| `ForwardedHeaders__RequireOriginSecret` | `true` (recommended): every request without the secret gets 403, so the API can only be reached through Vercel; `/health/*` stays open for the platform's probes |
| `ForwardedHeaders__ForwardLimit` | `1` when Vercel talks to the API directly (default); `2` when a proxy of yours (Caddy) sits in between and appends its own entry |
| `Cors__AllowedOrigins` | leave **empty** in proxy mode (one origin, no CORS). If you set it anyway, also list the site's own origin, because the origin check below would refuse its POSTs otherwise |

How it behaves (`OriginSecretGate` in `backend/src/JobHot.Api/Infrastructure/ForwardedHeadersSetup.cs`, first in the pipeline, before the rate limiter reads the address):

- A request with exactly one `x-origin-secret` header equal to the setting has its `X-Forwarded-For` / `-Proto` applied, from whatever peer address (Vercel's egress addresses are not a fixed list). The comparison is between SHA-256 digests, in fixed time.
- Any other request (no header, wrong value, a prefix or an extension of the real one, repeated or comma-joined values) has `X-Forwarded-For`, `-Proto` and `-Host` removed before ASP.NET reads them, so a visitor cannot pick their own address. Per-IP limits (SEC-06, NEW-23) then see the peer, as they would without a proxy.
- The secret header is always removed, so it never reaches an endpoint, a log line or an error page. The 403 of `RequireOriginSecret` does not say why.
- Address lists (`KnownNetworks`, `KnownProxies`) and the secret are alternatives: setting both is refused, because with a secret the sender's address is not checked.

Verified by running the real API harness (`bash backend/tests/run-e2e.sh`, .NET SDK 10.0.115): 25 scenario checks in `e2e/e2e_proxy.py` plus the start-up refusals. Removing the secret comparison makes 11 of them fail, so they do test it. **Not verified:** a real Vercel deployment sending the header (`[verify]`: step 3 of the preview checklist below), and a Caddy of yours between Vercel and the API with `ForwardLimit=2` (Caddy must pass Vercel's `X-Forwarded-For` through and append its own entry, which depends on its `trusted_proxies` setting).

## What Vercel's own pages say (read 2026-12-14)

- The rewrites page ([Rewrites on Vercel](https://vercel.com/docs/routing/rewrites), updated 2026-08-11) shows the same origin-secret set-up as `vercel.ts`: a `routes` entry with a `request.headers` transform, `op: set`, `args: "$ORIGIN_SECRET"` and `env: ["ORIGIN_SECRET"]`, and says that `set` replaces a value the visitor sent. It lists `x-real-ip`, `x-forwarded-for`, `x-forwarded-host` and `x-forwarded-proto` as forwarded to the origin.
- The same page says Vercel honours the upstream `Cache-Control` on external rewrites for projects created on or after 2026-04-06 (older ones opt in), which is why every proxy route sets `respectOriginCacheControl: false` and the API answers `no-store`.
- The [vercel.ts page](https://vercel.com/docs/project-configuration/vercel-ts) (updated 2026-08-25) requires that the final rules are in an exported `config` object using `vercel.json`'s property names, and allows only one of `vercel.ts` / `vercel.json`; it installs `@vercel/config` for types and helpers, which this repository leaves out on purpose (see above).
- **Neither page states a request-body size limit or a timeout for rewrites to external origins.** The upload test below stays necessary.

## Check on a real preview deploy

1. Set `API_ORIGIN` (staging) and `ORIGIN_SECRET` in the Preview scope, push a branch, and confirm the build passes the guards.
2. `curl -i https://<preview>/api/v1/health/live` returns the API's answer, and the API log shows the `x-origin-secret` header.
3. Send a request with a forged `x-origin-secret: x` header; the log must show the real secret, not `x` (the transform replaces it).
4. Upload sizes as in the table; note the largest body that passes.
5. Compare latency direct vs. proxied; note the cost in `docs/capacity.md`.
6. Two different users reading the same authenticated GET must not see each other's data.

## Undoing it

Delete the proxy route from `vercel.ts`, remove `scripts/vercel-proxy-guard.ts` from `prebuild`, and set absolute `VITE_API_BASE` plus the API's CORS origin list.
