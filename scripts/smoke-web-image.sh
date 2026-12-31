#!/usr/bin/env bash
# Builds the web image (Dockerfile, DEP-02), runs it, and checks what a browser and the orchestrator depend on. CI runs it (job `web-image`).
#   bash scripts/smoke-web-image.sh            (needs a running Docker daemon and curl; uses port 18090, change it with PORT=)
# It starts the container without an API behind it, so only the static side is checked; the routing to the API is covered by scripts/smoke-caddy.py.
# Nothing is pushed. The container and the test image are removed at the end. Exit 1 on any failure.
set -uo pipefail
cd "$(dirname "$0")/.."

IMAGE="${IMAGE:-jobhot-web:smoke}"
PORT="${PORT:-18090}"
BASE="http://127.0.0.1:${PORT}"
failures=0
check() { # check "<name>" <command...>
  local name="$1"; shift
  if "$@" >/dev/null 2>&1; then echo "PASS  $name"; else echo "FAIL  $name"; failures=$((failures + 1)); fi
}

command -v docker >/dev/null || { echo "docker is not installed" >&2; exit 2; }
docker info >/dev/null 2>&1 || { echo "the Docker daemon is not reachable" >&2; exit 2; }

echo ">> building $IMAGE"
docker build -t "$IMAGE" . || { echo "FAIL  the image does not build" >&2; exit 1; }

cid="$(docker run -d --rm -p "127.0.0.1:${PORT}:80" -e SITE_ADDRESS=:80 "$IMAGE")" || { echo "FAIL  the container does not start" >&2; exit 1; }
cleanup() { docker rm -f "$cid" >/dev/null 2>&1 || true; }
trap cleanup EXIT

for _ in $(seq 1 40); do curl -fs -o /dev/null "$BASE/" && break; sleep 0.5; done
curl -fs -o /dev/null "$BASE/" || { echo "FAIL  the container never answered on $BASE/" >&2; docker logs "$cid" >&2 || true; exit 1; }

headers() { curl -s -o /dev/null -D - "$@"; }                 # response headers only
header_of() { headers "${@:2}" | tr -d '\r' | grep -i "^$1:" | head -1 | cut -d: -f2- | sed 's/^ *//'; }
status_of() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

shell_hash="$(curl -s "$BASE/app-shell.html" | sha256sum | cut -d' ' -f1)"
asset="$(curl -s "$BASE/" | grep -oE '/assets/[A-Za-z0-9._-]+\.js' | head -1)"
check "the page names a fingerprinted script (the build produced assets)" test -n "$asset"

check "/ is served as HTML" test "$(status_of "$BASE/")" = 200
check "/ is not cached without revalidation (index.html: max-age=0, must-revalidate)" test "$(header_of cache-control "$BASE/")" = "public, max-age=0, must-revalidate"
check "a deep link (/jobs/12) falls back to the app shell" test "$(curl -s "$BASE/jobs/12" | sha256sum | cut -d' ' -f1)" = "$shell_hash"
check "a deep link answers 200, not a redirect or an error" test "$(status_of "$BASE/jobs/12")" = 200
check "an address that is no file and no client route is a real 404" test "$(status_of "$BASE/no-such-page")" = 404
check "...and that 404 carries the app shell, which draws the 404 page" test "$(curl -s "$BASE/no-such-page" | sha256sum | cut -d' ' -f1)" = "$shell_hash"
check "a fingerprinted asset is served" test "$(status_of "$BASE$asset")" = 200
check "a fingerprinted asset is cached for a year, immutable" test "$(header_of cache-control "$BASE$asset")" = "public, max-age=31536000, immutable"
check "a missing asset is a 404, never the HTML shell" test "$(status_of "$BASE/assets/does-not-exist-abc123.js")" = 404
check "assets are compressed on request" test "$(header_of content-encoding -H 'Accept-Encoding: gzip' "$BASE$asset")" = gzip
check "/health/ready is not public" test "$(status_of "$BASE/health/ready")" = 404
check "/server/anything-else is not routed to the SPA" test "$(status_of "$BASE/server/secret.php")" = 404
check "nosniff is set" test "$(header_of x-content-type-options "$BASE/")" = nosniff
check "a Content-Security-Policy is set" test -n "$(header_of content-security-policy "$BASE/")"
check "the Server header is hidden" test -z "$(header_of server "$BASE/")"
check "no HSTS over plain http (it is off until HSTS_VALUE is set and https is verified)" test -z "$(header_of strict-transport-security "$BASE/")"

sh_in_image() { docker run --rm --entrypoint sh "$IMAGE" -c "$1"; }
check "no source maps in the image" test "$(sh_in_image 'find /srv -name "*.map" | wc -l')" = 0
check "no .env file or secret in the image" test "$(sh_in_image 'find /srv /etc/caddy -name ".env*" | wc -l')" = 0
check "no Node.js in the image that runs" bash -c "! docker run --rm --entrypoint sh '$IMAGE' -c 'command -v node'"
check "no npm or npx in the image that runs" bash -c "! docker run --rm --entrypoint sh '$IMAGE' -c 'command -v npm || command -v npx || command -v yarn || command -v pnpm'"
check "no node_modules, package.json, sources or tool configuration where the recipe puts files (/srv, /etc/caddy, /app, /home, /root, /opt, /usr/src, /usr/local)" test "$(sh_in_image 'find /srv /etc/caddy /app /home /root /opt /usr/src /usr/local \( -name node_modules -o -name package.json -o -name package-lock.json -o -name vite.config.ts -o -name "tsconfig*.json" -o -name "*.tsx" -o -name "*.ts" \) 2>/dev/null | wc -l')" = 0
check "no console output left in the shipped scripts" test "$(sh_in_image 'grep -rEl "console\.(log|debug|info|warn|error)" /srv/assets | wc -l')" = 0

# DEP-19: the size of this build. It is printed, written to the run page next to the green check (GITHUB_STEP_SUMMARY, section `Web image`), and held under a ceiling.
# The ceiling guards against the mistakes that make this image large (Node or node_modules copied into the stage that runs: about +200 MB); it is deliberately loose and is tightened
# to the measured figure once the first green run has recorded it (docs/deploy.md section 5.1). Override with MAX_MB=.
size_bytes="$(docker image inspect "$IMAGE" --format '{{.Size}}')"
size_mb="$(awk -v b="$size_bytes" 'BEGIN { printf "%.1f", b / 1048576 }')"
app_kb="$(sh_in_image 'du -sk /srv | cut -f1' 2>/dev/null || echo '?')"
app_files="$(sh_in_image 'find /srv -type f | wc -l' 2>/dev/null || echo '?')"
echo ">> image size: ${size_mb} MB (the built app in /srv: ${app_kb} KB in ${app_files} files)"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  printf '### Web image\n\n| Image | Size | Layers | Built app (`/srv`) |\n|---|---:|---:|---:|\n| `%s` | %s MB | %s | %s KB in %s files |\n' \
    "$IMAGE" "$size_mb" "$(docker image inspect "$IMAGE" --format '{{len .RootFS.Layers}}')" "$app_kb" "$app_files" >> "$GITHUB_STEP_SUMMARY"
fi
check "the image is small (under ${MAX_MB:-120} MB)" awk -v b="$size_bytes" -v max="${MAX_MB:-120}" 'BEGIN { exit !(b / 1048576 < max) }'
if [[ "$failures" -gt 0 ]]; then echo "$failures check(s) failed"; docker logs "$cid" 2>&1 | tail -20 >&2; exit 1; fi
echo "All checks passed."
