# syntax=docker/dockerfile:1
# The web image (DEP-02): the Vite build served by Caddy with deploy/Caddyfile. Two stages, so Node and node_modules never reach the image that runs.
#
#   docker build -t jobhot-web .                                       same-origin API (the Caddyfile routes /api/* to the API)
#   docker build -t jobhot-web --build-arg VITE_API_BASE=https://api.example.com/api/v1 .
#   docker build -t jobhot-web --build-arg PROXY_IMAGE=jobhot-proxy .  on top of the image with proxy rate limits (deploy/caddy/Dockerfile, DEP-18)
#   docker build -t jobhot-web:<tag> --build-arg DEPLOY_ENV=production --build-arg VITE_OPERATOR_NAME=... --build-arg VITE_OPERATOR_ADDRESS=... --build-arg VITE_PRIVACY_EMAIL=... .
#                                                                       the image that goes to staging and production: scripts/legal-guard.ts then refuses to build without
#                                                                       the operator details the legal pages show (SEC-20, docs/deploy.md section 4)
#
# Only PUBLIC build arguments exist (the API base and the operator's name, address and privacy e-mail, which the legal pages print for everyone to read): every VITE_* value is copied into the browser bundle, and build arguments stay readable in `docker history`
# (scripts/env-guard.ts refuses secret-looking VITE_* values, and scripts/web-image.test.ts refuses any other ARG). Runtime settings (SITE_ADDRESS,
# API_UPSTREAM, HSTS_VALUE, ...) are environment variables of the container, see the header of deploy/Caddyfile.
#
# What the build proves before an image exists: `npm ci` from the lockfile, the prebuild guards, a production bundle without console output (SEC-25) and
# one that fits the Content-Security-Policy of deploy/Caddyfile (SEC-18). Caching, SPA fallback, headers and the API routes are the Caddyfile's job.
# NOT BUILT in the sandbox that wrote it (no Docker daemon there): scripts/smoke-web-image.sh builds and checks it, and CI runs that (job `web-image`).
ARG NODE_VERSION=22
ARG PROXY_IMAGE=caddy:2.10.0

# ---- build: dependencies from the lockfile, then the production bundle ----
# Debian-based on purpose: the lockfile carries the glibc native packages (esbuild, rollup, lightningcss, tailwind oxide), the same ones CI uses.
FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY index.html vite.config.ts vite.config.ts vite.dev-proxy.ts tsconfig.json tsconfig.app.json tsconfig.node.json ./
COPY public ./public
COPY src ./src
# The two stylesheets of the design system that src imports (src/index.css: tokens.css, src/components/cv/Library.tsx: cv.css). Without them the build stops with "Can't resolve '../docs/design/tokens.css'":
# .dockerignore keeps the rest of docs/ out. scripts/web-image.test.ts fails when src imports a file from outside src/ that this stage does not copy.
COPY docs/design/tokens.css docs/design/cv.css ./docs/design/
COPY scripts ./scripts
COPY deploy/Caddyfile ./deploy/Caddyfile
ARG VITE_API_BASE
# DEPLOY_ENV=production turns on scripts/legal-guard.ts: without the three operator values below the build stops instead of shipping legal pages that say "[chưa được cấu hình]".
ARG DEPLOY_ENV
ARG VITE_OPERATOR_NAME
ARG VITE_OPERATOR_ADDRESS
ARG VITE_PRIVACY_EMAIL
# true shows the employer plans tab and sponsored ordering (MIG-12). A public switch, not a secret.
ARG VITE_BILLING
ARG VITE_SOCIAL_PROVIDERS
# The public address (https://…), for the canonical tags of the prerendered pages and the Sitemap line in robots.txt (FEAT-33/34).
ARG VITE_SITE_URL
# An argument that was passed empty must behave like one that was not passed: the app then uses its same-origin defaults.
RUN for v in VITE_API_BASE DEPLOY_ENV VITE_OPERATOR_NAME VITE_OPERATOR_ADDRESS VITE_PRIVACY_EMAIL VITE_BILLING VITE_SITE_URL VITE_SOCIAL_PROVIDERS; do if [ -z "$(printenv "$v")" ]; then unset "$v"; fi; done; \
    npm run build \
    && node scripts/check-csp.ts \
    && node scripts/check-no-console.ts

# ---- web: Caddy and the build, nothing else ----
FROM ${PROXY_IMAGE} AS web
LABEL org.opencontainers.image.title="jobhot-web" \
      org.opencontainers.image.description="JobHot front end served by Caddy (SPA fallback, immutable asset cache, security headers, API routing)"
COPY --from=build /app/dist /srv
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY deploy/maintenance.html /etc/caddy/maintenance.html
# Ports 80 and 443 and the /data (certificates) and /config volumes come from the Caddy base image; mount /data on a named volume so certificates survive a redeploy.
