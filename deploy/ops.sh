#!/usr/bin/env bash
# What `make deploy`, `make rollback` and `make logs ENV=...` run (DEP-09). Use it through make:
#
#   make deploy   ENV=staging|prod [TAG=<image tag>] [CONFIRM=prod] [SMOKE_URL=https://...]
#   make rollback ENV=staging|prod [TAG=<earlier tag>] [CONFIRM=prod] [SMOKE_URL=...]
#   make logs     ENV=staging|prod [SERVICE=api] [TAIL=200]
#   make maintenance ENV=staging|prod MODE=on|off|status [CONFIRM=prod]    (DEP-10: the proxy answers every request with the 503 maintenance page while it is on)
#
# It drives the compose stack of DEP-03 (deploy/docker-compose.yml, written to meet the CONTRACT below; scripts/compose-files.test.mjs checks it, and
# scripts/test-ops-compose.sh runs this script through the real `docker compose` with stand-in services). The contract:
#   - deploy/docker-compose.yml (and optionally deploy/docker-compose.<env>.yml on top of it) with the services `api` and `db` (names can be changed with
#     API_SERVICE / DB_SERVICE) and the proxy; the images are referenced as ${JOBHOT_TAG}, which this script sets from TAG.
#   - services with a healthcheck: `up --wait` returns only when they are healthy, and that is what decides a deploy worked.
#   - the one-shot `migrate` service of DEP-06 runs before `api` through depends_on, so a deploy migrates by itself.
#   - the environment's secrets are in deploy/<env>.env (DEP-05): never committed (.gitignore), mode 600 (this script refuses anything group/other can read).
#   - the compose project is named jobhot-<env>: staging and prod never touch each other's containers, volumes or network. They cannot both own ports 80/443,
#     so staging normally gets its own host (docs/runbook-release.md).
#   - staging (DEP-15): deploy/docker-compose.staging.yml (fake mail, Staging environment) is required, and deploy/staging.env may not reuse a production secret, domain
#     or connection string (checked against deploy/prod.env when that file is on the same machine).
# Where it runs: on the server, or on a workstation with DOCKER_HOST=ssh://user@server (compose then talks to the server's Docker).
# Release history: deploy/.state/<env>.releases (one line per deploy or rollback: UTC time, kind, tag). Rollback goes to the tag before the current one.
# Not covered here: building and pushing images (DEP-01, DEP-02, DEP-08); the smoke test is DEP-14 (the `smoke` function below);
# undoing database migrations (never done: they only go forward; see `rollback` below); backups (`make backup`, scripts/db-backup.sh, DEP-07).
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "ops: $*" >&2; exit 1; }
note() { echo ">> $*"; }

COMMAND="${1:-}"
[[ -n "$COMMAND" ]] || die "usage: ENV=staging|prod bash deploy/ops.sh deploy|rollback|logs|maintenance"
case "$COMMAND" in deploy|rollback|logs|maintenance) ;; *) die "unknown command '$COMMAND' (deploy, rollback, logs, maintenance)" ;; esac
ENV_NAME="${ENV:-}"
case "$ENV_NAME" in staging|prod) ;; *) die "ENV must be staging or prod (got '${ENV_NAME}')" ;; esac

COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker-compose.yml}"
OVERRIDE_FILE="${COMPOSE_OVERRIDE:-deploy/docker-compose.${ENV_NAME}.yml}"
ENV_FILE="${ENV_FILE:-deploy/${ENV_NAME}.env}"
STATE_DIR="${STATE_DIR:-deploy/.state}"
PROJECT="jobhot-${ENV_NAME}"
RELEASES="${STATE_DIR}/${ENV_NAME}.releases"
# Maintenance mode (DEP-10): the proxy container sees this folder read-only; while the file `on` is in it, Caddy answers every request with the 503 page
# (deploy/Caddyfile, deploy/maintenance.html). Absolute, because compose resolves a relative bind source against the compose file's folder.
case "$STATE_DIR" in /*) MAINT_DIR="$STATE_DIR/maintenance-${ENV_NAME}" ;; *) MAINT_DIR="$(pwd)/$STATE_DIR/maintenance-${ENV_NAME}" ;; esac

command -v docker >/dev/null || die "docker is not installed (or DOCKER_HOST points nowhere): install Docker with the compose plugin"
[[ -f "$COMPOSE_FILE" ]] || die "$COMPOSE_FILE not found: run this from the repository root (the stack is deploy/docker-compose.yml, DEP-03)"
[[ -f "$ENV_FILE" ]] || die "$ENV_FILE not found: copy .env.example, fill in the real values for ${ENV_NAME} (docs/configuration.md) and chmod 600 it"
perm="$(stat -c '%a' "$ENV_FILE" 2>/dev/null || stat -f '%Lp' "$ENV_FILE")"
[[ "${perm: -2}" == "00" ]] || die "$ENV_FILE is readable by group or other (mode $perm): chmod 600 $ENV_FILE"

# ---- staging safety (DEP-15)
# KEY<TAB>VALUE for every assignment in an env file (comments and blank lines skipped, one pair of quotes removed). Values are never printed by the checks below.
env_pairs() { awk '/^[[:space:]]*(#|$)/ {next} {sub(/^[[:space:]]*export[[:space:]]+/, ""); i = index($0, "="); if (i < 2) next; k = substr($0, 1, i - 1); v = substr($0, i + 1); gsub(/^[[:space:]]+|[[:space:]]+$/, "", k); gsub(/^[[:space:]]+|[[:space:]]+$/, "", v); q = sprintf("%c", 39); if (v ~ /^".*"$/ || (substr(v, 1, 1) == q && substr(v, length(v), 1) == q && length(v) > 1)) v = substr(v, 2, length(v) - 2); print k "\t" v}' "$1"; }

if [[ "$ENV_NAME" == "staging" && "$COMMAND" != "logs" ]]; then
  if [[ "$COMPOSE_FILE" == "deploy/docker-compose.yml" && ! -f "$OVERRIDE_FILE" ]]; then
    die "$OVERRIDE_FILE not found: staging runs with the fake-mail override (DEP-15); without it the API would send real e-mail from staging"
  fi
  PROD_ENV_FILE="${PROD_ENV_FILE:-$(dirname "$ENV_FILE")/prod.env}"
  if [[ -f "$PROD_ENV_FILE" && "$(cd "$(dirname "$PROD_ENV_FILE")" && pwd)/$(basename "$PROD_ENV_FILE")" != "$(cd "$(dirname "$ENV_FILE")" && pwd)/$(basename "$ENV_FILE")" ]]; then
    shared="$(awk -F'\t' 'NR == FNR {if (tolower($1) ~ /(password|secret|key|connectionstrings|dsn)/ && length($2) >= 8) prod[$2] = 1; if ($1 == "SITE_ADDRESS" || $1 == "Email__Smtp__SiteUrl") site[$1 FS $2] = 1; next} ((tolower($1) ~ /(password|secret|key|connectionstrings|dsn)/ && length($2) >= 8 && ($2 in prod)) || (($1 FS $2) in site)) {print $1}' <(env_pairs "$PROD_ENV_FILE") <(env_pairs "$ENV_FILE") | sort -u | paste -sd, -)"
    [[ -z "$shared" ]] || die "$ENV_FILE shares a value with $PROD_ENV_FILE ($shared): staging gets its own secrets, domain and database account, never production's (docs/configuration.md)"
  fi
fi

mkdir -p "$MAINT_DIR" && chmod 755 "$MAINT_DIR" || die "cannot create $MAINT_DIR"
export MAINTENANCE_DIR="$MAINT_DIR"

compose() {
  local files=(-f "$COMPOSE_FILE")
  [[ -f "$OVERRIDE_FILE" ]] && files+=(-f "$OVERRIDE_FILE")
  docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${files[@]}" "$@"
}

# Production changes need a person to say so: CONFIRM=prod in the environment, or typing the word at a terminal.
confirm() {
  [[ "$ENV_NAME" == "prod" ]] || return 0
  [[ "${CONFIRM:-}" == "prod" ]] && return 0
  [[ -t 0 ]] || die "refusing to $1 PRODUCTION without CONFIRM=prod (there is no terminal to ask)"
  read -r -p "This will $1 PRODUCTION. Type 'prod' to continue: " answer
  [[ "$answer" == "prod" ]] || die "not confirmed"
}

current_tag() { if [[ -f "$RELEASES" ]]; then awk 'NF {t = $3} END {print t}' "$RELEASES"; fi; }
# The last tag that differs from the current one, in the order the stack actually ran them.
previous_tag() { if [[ -f "$RELEASES" ]]; then awk 'NF {if ($3 != last) {prev = last; last = $3}} END {print prev}' "$RELEASES"; fi; }
record() { mkdir -p "$STATE_DIR"; echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $1 $2" >> "$RELEASES"; }

# Maintenance switches are logged apart from the release history: rollback reads the last tag in that file.
mlog() { mkdir -p "$STATE_DIR"; echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $1 ${SUDO_USER:-${USER:-?}}" >> "${STATE_DIR}/${ENV_NAME}.maintenance"; }

# Bring the stack to one image tag and wait until every service with a healthcheck is healthy.
roll_to() {
  local tag="$1"
  [[ "$tag" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || die "'$tag' is not a valid image tag"
  export JOBHOT_TAG="$tag"
  if [[ "${NO_PULL:-}" != "1" ]]; then note "pulling the images for $tag"; compose pull || die "pulling the images for $tag failed: the running stack was not touched"; fi
  note "starting $PROJECT at $tag"
  compose up -d --remove-orphans --wait --wait-timeout "${WAIT:-180}"
}

# DEP-14. After every deploy and rollback: (1) /health/ready from INSIDE the API container (the proxy hides /health/*, so it cannot be asked from outside; this is
# the same URL the image's HEALTHCHECK uses, asked again once the stack is up), then (2) the public address: two curl checks, and the full scripted smoke test
# (scripts/smoke-deploy.sh) unless SMOKE_FULL=0. A failure of either makes the deploy fail, and a failed deploy puts the previous tag back.
# Where the public address and the staging smoke account come from: SMOKE_URL, or https://$SITE_ADDRESS from the env file; SMOKE_EMAIL / SMOKE_PASSWORD from the
# environment or, on staging only, from the env file (production has no smoke account, so it is never logged into); SMOKE_CREATE=1 seeds the account (staging only).
env_value() { env_pairs "$ENV_FILE" | awk -F'\t' -v k="$1" '$1 == k {v = $2} END {print v}'; }
smoke_settings() {
  if [[ -z "${SMOKE_URL:-}" ]]; then
    local addr; addr="$(env_value SITE_ADDRESS)"
    [[ "$addr" =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]] && SMOKE_URL="https://$addr"
  fi
  if [[ "$ENV_NAME" == "staging" ]]; then
    SMOKE_EMAIL="${SMOKE_EMAIL:-$(env_value SMOKE_EMAIL)}"; SMOKE_PASSWORD="${SMOKE_PASSWORD:-$(env_value SMOKE_PASSWORD)}"
    [[ -n "${SMOKE_CREATE:-}" ]] || SMOKE_CREATE="$(env_value SMOKE_CREATE)"
  else
    unset SMOKE_EMAIL SMOKE_PASSWORD SMOKE_CREATE
  fi
  export SMOKE_URL SMOKE_EMAIL SMOKE_PASSWORD SMOKE_CREATE
}
ready() {
  [[ "${SMOKE_READY:-1}" == "1" ]] || return 0
  local api="${API_SERVICE:-api}" tries=0
  until compose exec -T "$api" wget -q -O /dev/null http://127.0.0.1:8080/health/ready; do
    tries=$((tries + 1)); [[ $tries -lt "${READY_TRIES:-10}" ]] || { echo "ops: GET /health/ready inside the $api container did not answer 200 (the database must answer)" >&2; return 1; }
    sleep "${READY_DELAY:-3}"
  done
  note "/health/ready answers inside the $api container"
}
smoke() {
  ready || return 1
  smoke_settings
  if [[ -e "$MAINT_DIR/on" ]]; then note "maintenance mode is ON: the public address answers 503 by design, so only the check inside the API container was made (turn it off with: make maintenance ENV=$ENV_NAME MODE=off)"; return 0; fi
  if [[ -z "${SMOKE_URL:-}" ]]; then note "SMOKE_URL is not set and SITE_ADDRESS is not a domain name: no check of the public address (set SMOKE_URL to the site's address)"; return 0; fi
  local base="${SMOKE_URL%/}" path
  for path in / /api/v1/jobs; do
    curl -fsS -o /dev/null --max-time 10 --retry 8 --retry-delay 4 --retry-all-errors "${base}${path}" || { echo "ops: the check of ${base}${path} failed" >&2; return 1; }
  done
  note "the site answers (${base}/ and ${base}/api/v1/jobs)"
  # DEP-14: the full scripted smoke test (headers, job list shape, deep link, login, optional browser check) on every deploy; SMOKE_FULL=0 turns it off.
  if [[ "${SMOKE_FULL:-1}" == "1" ]]; then SMOKE_URL="$base" bash scripts/smoke-deploy.sh || { echo "ops: the full smoke test failed" >&2; return 1; }; fi
}

case "$COMMAND" in
  deploy)
    tag="${TAG:-}"
    if [[ -z "$tag" ]]; then
      [[ "$ENV_NAME" == "prod" ]] && die "prod needs an explicit TAG=<the tag staging already ran>, not whatever HEAD happens to be"
      tag="$(git rev-parse --short=12 HEAD 2>/dev/null)" || die "no TAG given and this is not a git checkout"
    fi
    confirm "deploy $tag to"
    previous="$(current_tag)"
    # A tag whose services never become healthy makes `up --wait` itself fail (found by the real-compose run, 2026-12-15): that is a failed
    # deploy too, and it must put the previous tag back, not leave the site down on the broken one.
    reason="failed its check after the start"
    if roll_to "$tag"; then smoke || ok=0; else reason="did not become healthy"; ok=0; fi
    if [[ "${ok:-1}" == "1" ]]; then
      record deploy "$tag"
      note "deployed $tag to ${ENV_NAME}${previous:+ (it was $previous; 'make rollback ENV=$ENV_NAME' goes back to it)}"
    else
      if [[ -n "$previous" ]]; then
        note "going back to $previous"
        roll_to "$previous" || die "$tag $reason, and going back to $previous failed too: the site may be down; look at 'make logs ENV=$ENV_NAME'"
        record rollback-auto "$previous"
        die "$tag $reason; the stack is back on $previous"
      fi
      die "$tag $reason and there is no earlier release to go back to: look at 'make logs ENV=$ENV_NAME'"
    fi
    ;;
  rollback)
    target="${TAG:-$(previous_tag)}"
    [[ -n "$target" ]] || die "no earlier release is recorded in $RELEASES: give TAG=<tag>"
    [[ "$target" != "$(current_tag)" ]] || die "$target is already the current release"
    confirm "roll back to $target on"
    roll_to "$target"
    smoke || die "now on $target, but it failed its check: look at 'make logs ENV=$ENV_NAME'"
    record rollback "$target"
    note "now on $target. Database migrations are NOT undone (they only go forward); if one of them does not suit this release, restore a backup (make restore) instead."
    ;;
  maintenance)
    case "${MODE:-}" in
      on)  confirm "switch maintenance mode ON for"; : >"$MAINT_DIR/on"; chmod 644 "$MAINT_DIR/on"; mlog on
           note "maintenance mode is ON for $ENV_NAME: the proxy answers 503 with the maintenance page (the API and database keep running). Turn it off: make maintenance ENV=$ENV_NAME MODE=off"
           note "this needs a proxy started by a deploy of this version (it mounts $MAINT_DIR); if the site still answers normally, deploy once, then run this again" ;;
      off) rm -f "$MAINT_DIR/on"; mlog off; note "maintenance mode is OFF for $ENV_NAME" ;;
      status) if [[ -e "$MAINT_DIR/on" ]]; then echo "maintenance: ON ($ENV_NAME)"; else echo "maintenance: off ($ENV_NAME)"; fi ;;
      *) die "usage: make maintenance ENV=$ENV_NAME MODE=on|off|status" ;;
    esac
    ;;
  logs)
    compose logs -f --tail "${TAIL:-200}" ${SERVICE:+"$SERVICE"}
    ;;
esac
