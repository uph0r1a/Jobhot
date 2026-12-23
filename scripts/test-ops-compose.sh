#!/usr/bin/env bash
# DEP-09: drives deploy/ops.sh through the REAL `docker compose` with stand-in services (needs a running Docker daemon; no registry for the tags).
# scripts/test-ops.sh proves the script's logic against a fake docker; this proves it against compose's real behaviour: `up --wait`, depends_on
# conditions, a one-shot migrate, healthchecks, project names, the release history. It does NOT prove the real images (DEP-01/02/18) or the real
# compose files (DEP-03): the stand-ins are tiny Python servers.
# Usage: bash scripts/test-ops-compose.sh        (STANDIN_BASE=<image with python3> to avoid pulling python:3.13-slim; STANDIN_PORT=18080)
set -uo pipefail
cd "$(dirname "$0")/.."
command -v docker >/dev/null && docker info >/dev/null 2>&1 || { echo "skip: no running Docker daemon"; exit 0; }
FX=scripts/fixtures/ops-standin; PORT="${STANDIN_PORT:-18080}"; W="$(mktemp -d)"; PASS=0; FAIL=0
cleanup() { JOBHOT_TAG=A docker compose -p jobhot-staging -f "$FX/docker-compose.yml" down -v >/dev/null 2>&1; rm -rf "$W"; }
trap cleanup EXIT
ok() { PASS=$((PASS+1)); echo "ok   $1"; }; bad() { FAIL=$((FAIL+1)); echo "FAIL $1"; }
has() { [[ "$3" == *"$2"* ]] && ok "$1" || bad "$1 (wanted '$2')"; }
for spec in A:ok B:ok C:unhealthy D:badjobs; do
  docker build -q --build-arg BASE="${STANDIN_BASE:-python:3.13-slim}" --build-arg MODE="${spec#*:}" --build-arg VERSION="${spec%%:*}" -t "jobhot-standin:${spec%%:*}" "$FX" >/dev/null || { echo "could not build the stand-in image"; exit 1; }
done
echo "X=1" > "$W/staging.env"; chmod 600 "$W/staging.env"
export ENV=staging COMPOSE_FILE="$FX/docker-compose.yml" COMPOSE_OVERRIDE="$W/none.yml" ENV_FILE="$W/staging.env" STATE_DIR="$W/state" NO_PULL=1 SMOKE_READY=0 SMOKE_FULL=0 WAIT=40 SMOKE_URL="http://127.0.0.1:$PORT" STANDIN_PORT="$PORT"
ops() { bash deploy/ops.sh "$@" 2>&1 </dev/null | grep -v "level=warning"; }
site() { curl -s -m 5 "http://127.0.0.1:$PORT/"; }
hist() { cat "$W/state/staging.releases" 2>/dev/null; }

out="$(TAG=A ops deploy)"; has "first deploy of A succeeds" "deployed A to staging" "$out"; has "A is serving" "api A" "$(site)"
out="$(TAG=B ops deploy)"; has "second deploy of B succeeds and names A as the way back" "it was A" "$out"; has "B is serving" "api B" "$(site)"
out="$(TAG=D ops deploy)"; has "a tag that is healthy but fails the public check is refused" "D failed its check after the start; the stack is back on B" "$out"; has "B is serving again" "api B" "$(site)"
out="$(TAG=C ops deploy)"; has "a tag whose services never turn healthy is refused" "C did not become healthy; the stack is back on B" "$out"; has "B is serving again" "api B" "$(site)"
has "both automatic rollbacks are recorded" "rollback-auto B" "$(hist)"
out="$(ops rollback)"; has "rollback goes to A" "now on A" "$out"; has "A is serving" "api A" "$(site)"
out="$(TAG=A ops rollback)"; has "rolling back to the current tag is refused" "already the current release" "$out"
unset NO_PULL
out="$(TAG=B ops deploy)"; has "a tag that cannot be pulled leaves the stack alone" "was not touched" "$out"; has "A is still serving" "api A" "$(site)"
n="$(docker ps -q --filter label=com.docker.compose.project=jobhot-staging | wc -l)"; [[ "$n" == 4 || "$n" == 3 ]] && ok "the stack has its services running ($n; the one-shot migrate has exited)" || bad "unexpected container count $n"
echo "$PASS passed, $FAIL failed"; [[ $FAIL == 0 ]]
