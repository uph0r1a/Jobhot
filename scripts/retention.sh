#!/usr/bin/env bash
# SEC-20 / GO-07: apply the data-retention rules the Privacy Policy promises (backend/db/maintenance/retention.sql).
# Run it on a schedule (for example weekly from cron on the database host). It prints how many rows each rule touched.
# Usage:   bash scripts/retention.sh
# Options (environment): MARIADB_ARGS ("-uroot" by default; prefer --defaults-extra-file=...), DB_NAME (jobhot)
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a ARGS <<<"${MARIADB_ARGS:--uroot}"
DB="${DB_NAME:-jobhot}"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ ]] || { echo "DB_NAME must be letters, digits and underscores" >&2; exit 1; }
command -v mariadb >/dev/null || { echo "mariadb client not found (apt install mariadb-client)" >&2; exit 1; }
mariadb "${ARGS[@]}" "$DB" < backend/db/maintenance/retention.sql
