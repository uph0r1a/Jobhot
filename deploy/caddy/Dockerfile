# Caddy with the rate-limit module (DEP-04). Build from the repository root:
#   docker build -f deploy/caddy/Dockerfile -t jobhot-proxy .
# Stock `caddy:2.10.0` runs deploy/Caddyfile unchanged, without proxy-level rate limits; this image adds them by installing
# deploy/caddy/ratelimit.caddy into the folder the Caddyfile imports from. DEP-02's web image can use this as its base.
# Checked by `bash scripts/smoke-caddy-image.sh` (`make proxy-image`, CI job `proxy-image`): it builds this file, runs `caddy list-modules | grep rate_limit` and
# `caddy validate`, and sends 31 sign-in POSTs (the 31st must be a 429). The job failed on main because the builder stage could not see CADDY_VERSION (see the ARG
# line in the build stage); the module's Caddyfile syntax was checked against its source at the pinned commit (caddyfile.go; its go.mod asks for Caddy v2.10.0, the
# version used here) and ratelimit.caddy is rejected as "unrecognized directive: rate_limit" by stock Caddy 2.10.0, as it should be. Static recipe checks:
# scripts/proxy-image.test.mjs. The image itself has still to be built by CI (TEST.md, DEP-18): the sandbox that fixed this has no Docker and no Go module proxy.
ARG CADDY_VERSION=2.10.0

FROM caddy:${CADDY_VERSION}-builder AS build
# An ARG declared before the first FROM is visible to FROM lines only; without this line `v${CADDY_VERSION}` below is just "v" and xcaddy fails (DEP-18).
ARG CADDY_VERSION
# Pinned to a commit (the module's last tag, v0.1.0, is older than the Caddyfile support used here). Bump deliberately: it is a build-time supply-chain input (NEW-84).
RUN xcaddy build v${CADDY_VERSION} --with github.com/mholt/caddy-ratelimit@5625512f24f6f59d6f64fb3aafe5eecff0b286db

FROM caddy:${CADDY_VERSION}
COPY --from=build /usr/bin/caddy /usr/bin/caddy
COPY deploy/caddy/ratelimit.caddy /etc/caddy/conf.d/ratelimit.caddy
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY deploy/maintenance.html /etc/caddy/maintenance.html
