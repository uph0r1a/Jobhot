#!/usr/bin/env bash
# NEW-132: the golden contract suite (backend/tests/contract/golden_contract.py, table in docs/golden-contract.md).
#   bash scripts/golden-contract.sh                                   against the in-memory harness (.NET SDK + python3; 2 database cases skipped)
#   BASE=http://127.0.0.1:8082 bash scripts/golden-contract.sh --real  against the real API on the LOCAL scratch MariaDB: all cases
# --real runs scripts/reset-db.sh before and after (it DROPS the local `jobhot` database). Start the API with a high RateLimiting__AuthPermitsPerMinute.
set -euo pipefail
cd "$(dirname "$0")/.."
SUITE=backend/tests/contract/golden_contract.py
python3 "$SUITE" --check-table

if [[ "${1:-}" == "--real" ]]; then
  : "${BASE:?set BASE to the address of the running API}"
  [[ "$BASE" =~ ^https?://(127\.0\.0\.1|localhost)(:|/|$) ]] || { echo "--real is for a local API only" >&2; exit 1; }
  bash scripts/reset-db.sh
  trap 'bash scripts/reset-db.sh' EXIT
  export GOLDEN_ADMIN_EMAIL="golden-admin-$$-$(date +%s)@golden.test" GOLDEN_ADMIN_PASSWORD="Golden#12345" GOLDEN_DB=1
  curl -fsS -o /dev/null -H 'Content-Type: application/json' "$BASE/api/v1/auth/register" \
    -d "{\"fullName\":\"Golden Admin\",\"email\":\"$GOLDEN_ADMIN_EMAIL\",\"password\":\"$GOLDEN_ADMIN_PASSWORD\",\"role\":\"user\",\"acceptTerms\":true}"
  mariadb -uroot jobhot -e "UPDATE users SET role = 'admin' WHERE email = '$GOLDEN_ADMIN_EMAIL'"
  BASE="$BASE" python3 "$SUITE"
  exit
fi

PORT="${PORT:-5097}"
dotnet build backend/tests/JobHot.Api.Harness -v q --nologo >/dev/null
env ASPNETCORE_URLS="http://127.0.0.1:$PORT" ASPNETCORE_ENVIRONMENT=Development Auth__RequireAdminTwoFactor=false RateLimiting__AuthPermitsPerMinute=1000 \
  RateLimiting__ContactPermitsPerHour=1000 RateLimiting__RatingPermitsPerHour=1000 \
  dotnet backend/tests/JobHot.Api.Harness/bin/Debug/net10.0/JobHot.Api.Harness.dll >/tmp/jobhot-harness-golden.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -fs "http://127.0.0.1:$PORT/health/live" >/dev/null 2>&1 && break; sleep 0.5; done
BASE="http://127.0.0.1:$PORT" python3 "$SUITE"
