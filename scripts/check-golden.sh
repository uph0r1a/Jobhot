#!/usr/bin/env bash
# MIG-01: replay the golden files (backend/contract/golden/) against the REAL PHP API on a freshly seeded LOCAL scratch database.
# Seeds `jobhot` from backend/db/seed/jobhot.sql only (no backend/db patches: that is the schema PHP was written for), starts `php -S`, sets one known password
# on every seeded account, replays 130 calls and compares each answer with the recorded one. Leaves the database freshly seeded.
# Usage: bash scripts/check-golden.sh        (LOCALHOST scratch only: it DROPS and rewrites the `jobhot` database; needs php-cli with PDO MySQL and mariadb)
# Environment: MARIADB_ARGS (default -uroot) is passed to the mariadb client; PHP reads JOBHOT_DB_HOST / _USER / _PASS / _SOCKET itself.
# To check another backend instead, run backend/contract/golden.py yourself (see its docstring), e.g. `--target dotnet` against the .NET legacy adapter.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v php >/dev/null || { echo "php not found (bash scripts/bootstrap-container.sh installs it)" >&2; exit 2; }
ARGS="${MARIADB_ARGS:--uroot}"
PORT="${GOLDEN_PORT:-8081}"

bash scripts/check-seed.sh >/dev/null
php -S "127.0.0.1:${PORT}" -t server >/tmp/golden-php.log 2>&1 &
PHP_PID=$!
trap 'kill "$PHP_PID" 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do curl -fs "http://127.0.0.1:${PORT}/index.php?action=get-stats" >/dev/null 2>&1 && break; sleep 0.2; done

# shellcheck disable=SC2086
python3 backend/contract/golden.py --base "http://127.0.0.1:${PORT}" --mysql-cli "mariadb ${ARGS} jobhot" --prepare
status=$?
bash scripts/check-seed.sh >/dev/null   # the run wrote to the database: leave it as the seed has it
exit $status
