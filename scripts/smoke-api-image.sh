#!/usr/bin/env bash
# Builds the API image (backend/Dockerfile, DEP-01), starts it against a throw-away MariaDB, and checks what the orchestrator and an attacker would care about.
# CI runs it (job `api-image`).
#   bash scripts/smoke-api-image.sh          (needs a running Docker daemon, curl and openssl; uses port 18091, change it with PORT=)
# Everything it creates (containers, network, volume) is removed at the end; nothing is pushed. All secrets used here are random and live only in this run.
# Exit 1 on any failure.
set -uo pipefail
cd "$(dirname "$0")/.."

IMAGE="${IMAGE:-jobhot-api:smoke}"
PORT="${PORT:-18091}"
RUN="jobhot-api-smoke-$$"
NET="$RUN-net"
DB="$RUN-db"
API="$RUN-api"
VOL="$RUN-keys"
VOL_FILES="$RUN-files"
BASE="http://127.0.0.1:${PORT}"
failures=0
check() { # check "<name>" <command...>
  local name="$1"; shift
  if "$@" >/dev/null 2>&1; then echo "PASS  $name"; else echo "FAIL  $name"; failures=$((failures + 1)); fi
}

command -v docker >/dev/null || { echo "docker is not installed" >&2; exit 2; }
docker info >/dev/null 2>&1 || { echo "the Docker daemon is not reachable" >&2; exit 2; }
command -v openssl >/dev/null || { echo "openssl is not installed" >&2; exit 2; }

cleanup() {
  docker rm -f "$API" "$DB" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  docker volume rm "$VOL" "$VOL_FILES" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo ">> building $IMAGE"
docker build -f backend/Dockerfile -t "$IMAGE" backend || { echo "FAIL  the image does not build" >&2; exit 1; }

# ---- what is in the image ----
inspect() { docker image inspect "$IMAGE" --format "$1"; }
in_image() { docker run --rm --entrypoint sh "$IMAGE" -c "$1"; }

check "it runs as a non-root user" bash -c "u=\$(docker run --rm --entrypoint id '$IMAGE' -u) && [ \"\$u\" != 0 ]"
check "the configured user is not root" bash -c "u=\$(docker image inspect '$IMAGE' --format '{{.Config.User}}') && [ -n \"\$u\" ] && [ \"\$u\" != root ] && [ \"\$u\" != 0 ]"
check "ASPNETCORE_URLS is http://+:8080" bash -c "docker image inspect '$IMAGE' --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -qx 'ASPNETCORE_URLS=http://+:8080'"
check "a HEALTHCHECK on /health/ready is configured" bash -c "docker image inspect '$IMAGE' --format '{{json .Config.Healthcheck.Test}}' | grep -q '/health/ready'"
check "no secret or connection string among the image's environment variables" bash -c "! docker image inspect '$IMAGE' --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -iE 'password|hashkey|connectionstrings|token|secret|keyspath'"
check "no password in the build history" bash -c "! docker history --no-trunc '$IMAGE' | grep -iE 'password=|hashkey'"
check "the key ring directory exists and belongs to the app user" bash -c "[ \"\$(docker run --rm --entrypoint sh '$IMAGE' -c 'stat -c %u /var/lib/jobhot/keys')\" = \"\$(docker run --rm --entrypoint id '$IMAGE' -u)\" ]"
check "no .NET SDK in the image" bash -c "! docker run --rm --entrypoint sh '$IMAGE' -c 'test -d /usr/share/dotnet/sdk'"
check "no source code or project files in the image" test "$(in_image 'find /app \( -name "*.cs" -o -name "*.csproj" -o -name "*.sln*" \) | wc -l')" = 0
check "no .env file or user secrets in the image" test "$(in_image 'find /app -name ".env*" -o -name "secrets.json" | wc -l')" = 0
check "ICU is installed (the code normalises Vietnamese text)" bash -c "docker run --rm --entrypoint sh '$IMAGE' -c 'apk info -e icu-libs'"
size_mb="$(inspect '{{.Size}}' | awk '{ printf "%d", $1 / 1048576 }')"
echo ">> image size: ${size_mb} MB"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then # DEP-20: the size of this build is recorded on the run page, next to the green check
  printf '### API image\n\n| Image | Size | Layers |\n|---|---:|---:|\n| `%s` | %s MB | %s |\n' "$IMAGE" "$size_mb" "$(docker image inspect "$IMAGE" --format '{{len .RootFS.Layers}}')" >> "$GITHUB_STEP_SUMMARY"
fi
check "the image is small (under 250 MB)" test "$size_mb" -lt 250

# ---- it refuses to start without configuration (nothing is baked in) ----
out="$(docker run --rm "$IMAGE" 2>&1)"; code=$?
check "without configuration the API refuses to start" test "$code" -ne 0
check "and says which settings are missing" bash -c "echo \"\$1\" | grep -q 'The configuration is not usable'" _ "$out"

# ---- it runs, is ready only with a database, and is unhealthy without one ----
db_password="$(openssl rand -hex 16)"
hash_key="$(openssl rand -base64 32)"
docker network create "$NET" >/dev/null && docker volume create "$VOL" >/dev/null && docker volume create "$VOL_FILES" >/dev/null || { echo "FAIL  could not create the network and volume" >&2; exit 1; }
docker run -d --name "$DB" --network "$NET" -e MARIADB_RANDOM_ROOT_PASSWORD=1 -e MARIADB_DATABASE=jobhot -e MARIADB_USER=jobhot_app -e "MARIADB_PASSWORD=$db_password" mariadb:10.11 >/dev/null \
  || { echo "FAIL  could not start MariaDB" >&2; exit 1; }
for _ in $(seq 1 60); do docker exec "$DB" mariadb -ujobhot_app "-p$db_password" jobhot -e 'select 1' >/dev/null 2>&1 && break; sleep 1; done
docker exec "$DB" mariadb -ujobhot_app "-p$db_password" jobhot -e 'select 1' >/dev/null 2>&1 || { echo "FAIL  MariaDB never became ready" >&2; docker logs "$DB" >&2; exit 1; }

# Started the way deploy/docker-compose.yml starts it (DEP-12): read-only root filesystem with only /tmp writable, no capabilities, no new privileges.
docker run -d --name "$API" --network "$NET" -p "127.0.0.1:${PORT}:8080" \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true --pids-limit 256 -e DOTNET_EnableDiagnostics=0 \
  --health-interval=2s --health-timeout=3s --health-start-period=5s --health-retries=2 \
  -e ASPNETCORE_ENVIRONMENT=Production \
  -e "ConnectionStrings__JobHot=Server=$DB;Port=3306;Database=jobhot;User ID=jobhot_app;Password=$db_password" \
  -e "Security__HashKey=$hash_key" \
  -e DataProtection__KeysPath=/var/lib/jobhot/keys -v "$VOL:/var/lib/jobhot/keys" \
  -e Storage__Path=/var/lib/jobhot/files -v "$VOL_FILES:/var/lib/jobhot/files" \
  -e Email__Smtp__Host=mail.smoketest.dev -e Email__Smtp__FromAddress=noreply@smoketest.dev -e Email__Smtp__SiteUrl=https://smoketest.dev \
  "$IMAGE" >/dev/null || { echo "FAIL  the API container does not start" >&2; exit 1; }

for _ in $(seq 1 60); do curl -fs -o /dev/null "$BASE/health/live" && break; sleep 1; done
status_of() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
health_of() { docker inspect "$API" --format '{{.State.Health.Status}}'; }
wait_for() { # wait_for <seconds> <command...>
  local seconds="$1"; shift
  for _ in $(seq 1 "$seconds"); do "$@" >/dev/null 2>&1 && return 0; sleep 1; done
  return 1
}

check "/health/live answers 200" test "$(status_of "$BASE/health/live")" = 200
check "/health/ready answers 200 with the database up" test "$(status_of "$BASE/health/ready")" = 200
check "Docker reports the container healthy" wait_for 60 bash -c "[ \"\$(docker inspect '$API' --format '{{.State.Health.Status}}')\" = healthy ]"
check "the process runs as a non-root user" bash -c "[ \"\$(docker exec '$API' id -u)\" != 0 ]"
check "the root filesystem is read-only (DEP-12)" bash -c "[ \"\$(docker inspect '$API' --format '{{.HostConfig.ReadonlyRootfs}}')\" = true ] && ! docker exec '$API' sh -c 'touch /app/.w' 2>/dev/null"
check "/tmp is writable, so the API can work with a read-only root (DEP-12)" docker exec "$API" sh -c 'touch /tmp/.w && rm /tmp/.w'
check "the process has no capabilities (DEP-12)" bash -c "docker exec '$API' sh -c 'grep ^CapEff /proc/1/status' | grep -q '0000000000000000'"
check "the key ring volume is writable by that user" docker exec "$API" sh -c 'touch /var/lib/jobhot/keys/.w && rm /var/lib/jobhot/keys/.w'
check "the Server header is not sent" bash -c "! curl -sI '$BASE/health/live' | grep -i '^server:'"
check "neither secret appears in the container's log" bash -c "! docker logs '$API' 2>&1 | grep -F -e '$db_password' -e '$hash_key'"

docker stop "$DB" >/dev/null 2>&1
check "/health/ready turns 503 when the database is gone" wait_for 30 bash -c "[ \"\$(curl -s -o /dev/null -w '%{http_code}' '$BASE/health/ready')\" = 503 ]"
check "/health/live stays 200 (liveness does not depend on the database)" test "$(status_of "$BASE/health/live")" = 200
check "Docker reports the container unhealthy (the HEALTHCHECK uses /health/ready)" wait_for 60 bash -c "[ \"\$(docker inspect '$API' --format '{{.State.Health.Status}}')\" = unhealthy ]"

if [[ "$failures" -gt 0 ]]; then echo "$failures check(s) failed"; docker logs "$API" 2>&1 | tail -30 >&2; exit 1; fi
echo "All checks passed."
