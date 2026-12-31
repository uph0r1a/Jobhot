#!/usr/bin/env bash
# Drop and re-import the LOCAL scratch `jobhot` database from backend/db/seed/jobhot.sql (scripts/check-seed.sh imports and asserts it), then apply backend/db/*.sql.
# Use it before AND after any destructive probe (admin-delete-*, DELETE statements), and whenever a tool call errored
# half-way (e.g. "output was not valid UTF-8") — the side effects of that command may already have happened.
# Usage: bash scripts/reset-db.sh          LOCALHOST (unix socket) ONLY; never point this at shared/staging data.
set -euo pipefail
cd "$(dirname "$0")/.."
MDB=(mariadb -uroot --default-character-set=utf8mb4)
"${MDB[@]}" -e "select 1" >/dev/null 2>&1 || { echo "cannot connect to local MariaDB as root (try: bash scripts/bootstrap-container.sh)" >&2; exit 1; }
bash scripts/check-seed.sh   # drops `jobhot`, imports the committed seed with a latin1 client, asserts row counts + Vietnamese bytes
# Forward-only schema patches for the ASP.NET Core API (backend/db/*.sql) — until EF Core migrations exist.
for patch in backend/db/*.sql; do "${MDB[@]}" jobhot < "$patch"; done
q() { "${MDB[@]}" -N -e "select count(*) from jobhot.$1"; }
echo ">> jobhot reset: users=$(q users) jobs=$(q jobs) applications=$(q applications) + backend/db patches applied"
