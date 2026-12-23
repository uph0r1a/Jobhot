#!/usr/bin/env bash
# Builds the proxy image with the rate-limit module (deploy/caddy/Dockerfile, DEP-18), then checks what the issue asks for: the module is compiled in, the Caddyfile
# validates with ratelimit.caddy installed, and the 31st quick POST to the sign-in route is answered 429 by the proxy itself.
# CI runs it (job `proxy-image`).
#   bash scripts/smoke-caddy-image.sh        (needs a running Docker daemon and curl, and a network that reaches the Go module proxy; port 18095, change it with PORT=)
# No API is needed: the rate limit runs before the request is proxied, so the first 30 POSTs get the proxy's own 502 ("upstream unreachable") and the 31st gets 429.
# Everything it creates is removed at the end; nothing is pushed. Exit 1 on any failure.
set -uo pipefail
cd "$(dirname "$0")/.."

IMAGE="${IMAGE:-jobhot-proxy:smoke}"
PORT="${PORT:-18095}"
RUN="jobhot-proxy-smoke-$$"
BASE="http://127.0.0.1:${PORT}"
failures=0
check() { # check "<name>" <command...>
  local name="$1"; shift
  if "$@" >/dev/null 2>&1; then echo "PASS  $name"; else echo "FAIL  $name"; failures=$((failures + 1)); fi
}
code_of() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
wait_for() { # wait_for <seconds> <command...>
  local n="$1"; shift
  for _ in $(seq 1 "$n"); do "$@" >/dev/null 2>&1 && return 0; sleep 1; done
  return 1
}

command -v docker >/dev/null || { echo "docker is not installed" >&2; exit 2; }
docker info >/dev/null 2>&1 || { echo "the Docker daemon is not reachable" >&2; exit 2; }
command -v curl >/dev/null || { echo "curl is not installed" >&2; exit 2; }

cleanup() { docker rm -f "$RUN" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo ">> building $IMAGE"
docker build -f deploy/caddy/Dockerfile -t "$IMAGE" . || { echo "FAIL  the image builds"; exit 1; }
echo "PASS  the image builds"

check "the rate_limit module is compiled in" bash -c "docker run --rm '$IMAGE' caddy list-modules | grep -q rate_limit"
check "caddy validate accepts /etc/caddy/Caddyfile with ratelimit.caddy installed" docker run --rm "$IMAGE" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
check "ratelimit.caddy is installed where the Caddyfile imports from" docker run --rm "$IMAGE" test -f /etc/caddy/conf.d/ratelimit.caddy

# SITE_ADDRESS=:80 keeps it plain http (no certificate). The upstream is a closed port on purpose: see the header of this file.
docker run -d --name "$RUN" -p "127.0.0.1:${PORT}:80" -e SITE_ADDRESS=:80 -e API_UPSTREAM=127.0.0.1:9 "$IMAGE" >/dev/null || { echo "FAIL  the container starts"; exit 1; }
check "the proxy answers" wait_for 30 bash -c "[ \"\$(curl -s -o /dev/null -w '%{http_code}' '$BASE/')\" != 000 ]"

login() { code_of -X POST -H 'Content-Type: application/json' -d '{}' "$BASE/api/v1/auth/login"; }
codes=()
for _ in $(seq 1 31); do codes+=("$(login)"); done
check "the first 30 sign-in POSTs are not rate limited (got: ${codes[*]:0:30})" bash -c "! printf '%s\n' ${codes[*]:0:30} | grep -qx 429"
check "the 31st sign-in POST is answered 429 by the proxy (got: ${codes[30]})" test "${codes[30]}" = 429
check "the 429 carries a Retry-After header" bash -c "curl -si -X POST '$BASE/api/v1/auth/login' | grep -qi '^retry-after:'"
check "other routes are not limited (GET /api/v1/jobs is not 429)" test "$(code_of "$BASE/api/v1/jobs")" != 429
check "the SPA route still answers (GET / is not 429)" test "$(code_of "$BASE/")" != 429
# The per-request "dial tcp ... refused" errors (logger http.log.error, or http.handlers.reverse_proxy) are expected here: the upstream is closed on purpose.
# Any other error-level line, including a refused one that is not about the closed upstream port 9, still fails the check.
check "the log shows no start-up or configuration error" bash -c "! docker logs '$RUN' 2>&1 | grep '\"level\":\"error\"' | grep -v '\"logger\":\"http.log.error\"' | grep -v 'dial tcp 127.0.0.1:9: connect: connection refused' | grep -q ."
check "the log does not mention an unrecognized directive" bash -c "! docker logs '$RUN' 2>&1 | grep -qi 'unrecognized directive'"

if [[ "$failures" -gt 0 ]]; then echo "$failures check(s) failed"; docker logs "$RUN" 2>&1 | tail -30 >&2; exit 1; fi
echo "All checks passed."
