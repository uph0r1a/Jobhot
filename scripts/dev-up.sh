#!/usr/bin/env bash
# Start the local dev stack: MariaDB seed (imported + checked) -> ASP.NET Core API on :8082 -> Vite on :5173 with a proxy.
# Requires: mariadb client + running MariaDB on localhost, the .NET SDK, node/npm, python3.  LOCALHOST ONLY — never deploy this stack.
# Usage: bash scripts/dev-up.sh [--reset]     (--reset drops and re-imports the local `jobhot` database)
set -euo pipefail
cd "$(dirname "$0")/.."

for t in mariadb node npm python3 dotnet openssl; do command -v "$t" >/dev/null || { echo "missing tool: $t" >&2; exit 1; }; done
MDB=(mariadb -uroot --default-character-set=utf8mb4)
"${MDB[@]}" -e "select 1" >/dev/null 2>&1 || { echo "cannot connect to local MariaDB as root (is it running?)" >&2; exit 1; }

count() { "${MDB[@]}" -N -e "select count(*) from jobhot.$1" 2>/dev/null || echo 0; }
if [[ "${1:-}" == "--reset" ]]; then "${MDB[@]}" -e "DROP DATABASE IF EXISTS jobhot"; fi
if [[ "$(count jobs)" == "0" ]]; then
  echo ">> importing seed (scripts/check-seed.sh: drops jobhot, imports backend/db/seed/jobhot.sql, asserts counts + Vietnamese)"
  bash scripts/check-seed.sh
fi
J=$(count jobs); A=$(count applications); U=$(count users)
[[ "$J" == "10" && "$A" == "6" ]] || { echo "seed check failed: jobs=$J (want 10) applications=$A (want 6); run with --reset" >&2; exit 1; }
VN=$("${MDB[@]}" -N -e "select name from jobhot.categories where name like 'Công nghệ%' limit 1")
[[ "$VN" == "Công nghệ thông tin" ]] || { echo "Vietnamese round-trip failed (got: '$VN')" >&2; exit 1; }
echo ">> seed ok: users=$U jobs=$J applications=$A; Vietnamese round-trip ok"
echo ">> NOTE: seeded deadlines are in the past (NEW-107) — 'no open jobs' is a data issue, not a UI bug."

[[ -d node_modules ]] || npm ci
# A limited database user for the API (never root); a fresh local password on every run.
DB_PW=$(openssl rand -hex 16)
"${MDB[@]}" -e "CREATE USER IF NOT EXISTS 'jobhot_api'@'127.0.0.1' IDENTIFIED BY '$DB_PW'; ALTER USER 'jobhot_api'@'127.0.0.1' IDENTIFIED BY '$DB_PW'; GRANT SELECT, INSERT, UPDATE, DELETE ON jobhot.* TO 'jobhot_api'@'127.0.0.1';"
ConnectionStrings__JobHot="Server=127.0.0.1;Database=jobhot;User ID=jobhot_api;Password=$DB_PW" \
  dotnet run --project backend/src/JobHot.Api >/tmp/jobhot-api.log 2>&1 & API_PID=$!
trap 'kill $API_PID 2>/dev/null || true' EXIT
for _ in $(seq 1 90); do
  curl -fsS "http://127.0.0.1:8082/api/v1/stats" >/dev/null 2>&1 && break
  kill -0 $API_PID 2>/dev/null || break
  sleep 1
done
curl -fsS "http://127.0.0.1:8082/api/v1/stats" >/dev/null || { echo "API did not start; see /tmp/jobhot-api.log" >&2; exit 1; }
echo ">> API  http://127.0.0.1:8082/api/v1   |  App  http://localhost:5173   (Ctrl-C stops both)"
npx vite --config vite.app.config.ts --port 5173 --strictPort
