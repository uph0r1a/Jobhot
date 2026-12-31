# Custom domain: front end on `example.com`, API on `api.example.com` (VER-02)

Use this layout when the front end is on a static host such as Vercel and the API runs somewhere else (the VPS from `docs/decisions/ADR-frontend-host.md`). The alternatives are the single-origin VPS (Caddy serves both, nothing here applies) and the Vercel `/api` proxy (`docs/vercel-api-proxy.md`, which is also same-origin).

Status: the build guard and its tests are in the repo. **No domain was bought, no DNS was touched and nothing was deployed**, and the Caddy block below was not run (no `caddy` binary in this environment). Items marked `[verify]` need a real deployment.

## Origin versus site (why the domain matters)

- An **origin** is scheme + host + port. `https://example.com` and `https://api.example.com` are different origins, so the browser applies CORS to every call between them.
- A **site** is the registrable domain (the name under a public suffix such as `.com`). `example.com` and `api.example.com` are the **same site**, so `SameSite=Lax` and `SameSite=Strict` cookies are still sent on calls from one to the other.
- `*.vercel.app` is on the public suffix list, so `jobhot.vercel.app` is its own site. An API on `api.example.com` is then **cross-site** to it: its cookies are third-party cookies, which Safari and Firefox block by default and Chrome may restrict by user setting. `[verify]` the current per-browser behaviour before relying on either way.
- Since SEC-10 (2026-12-20) the web app signs in with an httpOnly cookie, so the same-site rule is live: a UI and an API on different sites lose the session in browsers that block third-party cookies. That is the reason to use one registrable domain (or one origin behind Caddy or the Vercel proxy).

## Layout

| Name | Points to | Notes |
|---|---|---|
| `example.com` | the static host (Vercel project) | the SPA; the canonical address |
| `www.example.com` | redirect to `example.com` | configured in the host's domain settings |
| `api.example.com` | the VPS (A/AAAA record) | Caddy gets the certificate; the API is private behind it |

DNS records for the static host: add the domain in the host's settings and use exactly the records it shows (they are per project and can change; they were not checked here). Wait for the certificate to be issued before switching traffic.

Caddy block for the API host (same body caps as `deploy/Caddyfile`; untested):

```
api.example.com {
	encode zstd gzip
	header {
		X-Content-Type-Options nosniff
		-Server
	}
	handle /health/* {
		respond 404
	}
	handle /api/v1/me/cv {
		request_body {
			max_size 6MiB
		}
		reverse_proxy {$API_UPSTREAM:api:8080}
	}
	@pictures path /api/v1/me/avatar /api/v1/auth/register
	handle @pictures {
		request_body {
			max_size 3MiB
		}
		reverse_proxy {$API_UPSTREAM:api:8080}
	}
	handle {
		request_body {
			max_size 1MB
		}
		reverse_proxy {$API_UPSTREAM:api:8080}
	}
}
```


## Settings

| Where | Setting | Value |
|---|---|---|
| | `VITE_API_BASE` | `https://api.example.com/api/v1` |
| | `SITE_URL` | `https://example.com` (read only by `scripts/site-guard.ts`) |
| | `SITE_DOMAIN` | only if the site is on a subdomain: `example.com` |
| API | `Cors__AllowedOrigins__0` | `https://example.com` (exact origin: no `*`, no path, no trailing slash) |
| API | `Email__Smtp__SiteUrl` | `https://example.com` (links in e-mails) |
| API | `ForwardedHeaders__Enabled` | `true`, with `ForwardedHeaders__KnownNetworks__0` set to Caddy's network (NEW-133; for example `172.16.0.0/12` for a Docker network). A list replaces the loopback default, so also list `127.0.0.0/8` if Caddy runs on the same host. No Vercel hop here, so no secret (NEW-135) |
| API | `Cors__AllowCredentials` | `true` only when the UI and the API are on different origins of one site (the cookie needs it); leave it off behind one origin (Caddy, the Vercel proxy) |
| API | `Cors__RejectUnlistedOrigins` | `true` (default): see below |

## What the API checks (NEW-136)

- **At start-up, outside Development**, every `Cors__AllowedOrigins__n` must be an absolute `https` origin written exactly as a browser sends it: no `*`, path, query, fragment, user info, trailing slash or default port (`https://example.com`, not `https://example.com/` or `https://example.com:443`). Anything else can never match, so the API refuses to start and names the entry. Development also accepts `http://localhost:5173`. `AllowCredentials=true` with no origin listed is refused too.
- **On every response** to a listed origin: `Content-Disposition` and `Retry-After` are exposed to the page (the CV download reads the file name from the first; without it a page on another origin cannot see it), and the answer to a preflight may be cached for an hour.
- **On POST / PUT / PATCH / DELETE** with an `Origin` header that is neither listed nor the API's own origin, the API answers 403 `forbidden_origin` before authentication (`Cors__RejectUnlistedOrigins`, default `true`). CORS alone only hides the answer from a foreign page; this also stops the request from running, which is what protects a cookie session. Requests without an `Origin` header (curl, servers) are unaffected, and the check is off when no origin is listed (same-origin deployments and the Vercel proxy).

## The build guard

`scripts/site-guard.ts` runs in `npm run build`. If `VITE_API_BASE` is an absolute URL it checks, against `SITE_URL`, that:

- the API host is the site's domain or a subdomain of it, matched on a dot boundary (`api.notexample.com` and `example.com.evil.test` fail);
- the API URL is https and `SITE_URL` is an https origin with no path;
- `SITE_DOMAIN` is not a shared hosting suffix such as `vercel.app`.

It is skipped for relative URLs (same origin or the proxy), for preview builds (they live on `*.vercel.app`; `preview-guard` makes them use the staging API), and for local builds without `SITE_URL`. On a Vercel production build with an absolute API URL, `SITE_URL` is required. `ALLOW_CROSS_SITE_API=1` accepts a cross-site API on purpose. The suffix list is a hint, not the full public suffix list.

## The session cookie (SEC-10, done in code 2026-12-20)

- Implemented in `backend/src/JobHot.Api/Infrastructure/SessionCookie.cs`: the browser app sends `X-JobHot-Client: web`, login then sets `__Host-jobhot_session` (over plain http in development: `jobhot_session`) and returns no token in the body; `POST /auth/logout` clears it.
- Host-only cookie set by `api.example.com`: **no `Domain` attribute** (so `blog.example.com` never receives it), `Secure`, `HttpOnly`, `SameSite=Lax` (Strict if no cross-site navigation needs the session), `Path=/`, and the `__Host-` name prefix.
- The browser call needs `credentials: 'include'` (`src/lib/api.ts`), and the API needs CORS with credentials for the **exact** origin plus `Vary: Origin`. Set `Cors__AllowCredentials=true` for that (implemented 2026-12-05: exact origins only, never `*`, and `Vary: Origin` when more than one origin is listed). The cookie itself and the CSRF header check are done (NEW-136, SEC-10); the real-stack run is in `TEST.md`. `X-JobHot-Client` is in the CORS allowed headers.
- **`SameSite` is not CSRF protection across subdomains.** Another subdomain of `example.com` (a forgotten DNS entry, a user-content host, a taken-over name) is same-site, so its requests carry the cookie. The anti-forgery check from SEC-10 is in place: a state-changing call with the cookie must carry `X-JobHot-Client: web` (403 `csrf_required` otherwise) and the unlisted-origin gate verifies `Origin`; keep `Cors__AllowedOrigins` exact so a sibling subdomain is never on the list. Do not put user-uploaded content on a sibling subdomain.
- HSTS: `includeSubDomains` also covers `api.` and every other subdomain; turn it on only after all of them serve https (DEP-04).

## Previews

Previews are on `*.vercel.app`, so a cross-origin cookie from a preview to the staging API is cross-site. Either run previews in proxy mode (`API_ORIGIN`, relative `VITE_API_*`, `docs/vercel-api-proxy.md`) or give previews a name under your own domain (for example `pr-12.preview.example.com`; whether the plan supports that was not checked) `[verify]`. With the cookie session, a preview on `*.vercel.app` talking to a staging API on another site will not keep its session in Safari and Firefox: use proxy mode for previews.

## Check on a real deployment

1. `curl -sI https://api.example.com/health/live` is 404 from outside, and `https://api.example.com/api/v1/...` answers over https.
2. Preflight: `curl -si -X OPTIONS https://api.example.com/api/v1/jobs -H 'Origin: https://example.com' -H 'Access-Control-Request-Method: GET'` returns `Access-Control-Allow-Origin: https://example.com` (not `*`). The same with `Origin: https://evil.test` returns no such header.
3. In the browser on `https://example.com`: no CORS errors in the console; sign-in works; the avatar upload (up to 2 MB) and CV upload (up to 5 MB) pass.
4. The cookie shows as host-only on `api.example.com` with `Secure`, `HttpOnly`, `SameSite=Lax`, and is sent from `example.com` but not from a page on another site.
5. A build with a deliberately wrong `VITE_API_BASE` (another domain) fails in `site-guard`.

## Undoing it

Remove `scripts/site-guard.ts` from `prebuild`, and either set both `VITE_API_*` back to relative paths (single origin or the proxy) or keep absolute URLs with `ALLOW_CROSS_SITE_API=1`.
