# Caddy with the rate-limit module (DEP-04). Build from the repository root:
#   docker build -f deploy/caddy/Dockerfile -t jobhot-proxy .
# Stock `caddy:2.10.0` runs deploy/Caddyfile unchanged, without proxy-level rate limits; this image adds them by installing
# deploy/caddy/ratelimit.caddy into the folder the Caddyfile imports from. DEP-02's web image can use this as its base.
# Checked by `bash scripts/smoke-caddy-image.sh` (`make proxy-image`, CI job `proxy-image`): it builds this file, runs `caddy list-modules | grep rate_limit` and
# `caddy validate`, and sends 31 sign-in POSTs (the 31st must be a 429). The sandbox that wrote this file had no Docker and no Go module proxy, so that script
# has not run yet (TEST.md, DEP-18); the module's Caddyfile syntax was checked against its source at the pinned commit and ratelimit.caddy was rejected as
# "unrecognized directive: rate_limit" by stock Caddy 2.10.0, as it should be. Static recipe checks: scripts/proxy-image.test.mjs.
ARG CADDY_VERSION=2.10.0

FROM caddy:${CADDY_VERSION}-builder AS build
# Pinned to a commit (the module's last tag, v0.1.0, is older than the Caddyfile support used here). Bump deliberately: it is a build-time supply-chain input (NEW-84).
RUN xcaddy build v${CADDY_VERSION} --with github.com/mholt/caddy-ratelimit@5625512f24f6f59d6f64fb3aafe5eecff0b286db

FROM caddy:${CADDY_VERSION}
COPY --from=build /usr/bin/caddy /usr/bin/caddy
COPY deploy/caddy/ratelimit.caddy /etc/caddy/conf.d/ratelimit.caddy
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY deploy/maintenance.html /etc/caddy/maintenance.html
