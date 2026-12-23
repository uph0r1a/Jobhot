#!/usr/bin/env bash
# Go-live gate (GO-06; SEC-21, SEC-23). Run it against the PRODUCTION database before launch and after every restore or deploy:
#   * no account from the demo seed exists (found by e-mail or by the demo password hash they share), and
#   * at least one administrator exists (created with `admin create`, docs/first-admin.md).
# READ-ONLY: it only runs two SELECTs.
# Usage:   MARIADB_ARGS="-h db.internal -uapp -p..." bash scripts/check-no-test-users.sh        (DB_NAME defaults to jobhot)
set -euo pipefail
cd "$(dirname "$0")/.."

read -r -a ARGS <<<"${MARIADB_ARGS:--uroot}"
DB="${DB_NAME:-jobhot}"
SQL=(mariadb "${ARGS[@]}" --default-character-set=utf8mb4 -N -B "$DB")

fail() { echo "NOT READY FOR PRODUCTION: $*" >&2; exit 1; }

query=$(node scripts/production-schema.mjs test-user-query) || fail "could not derive the seeded accounts from backend/db/seed/jobhot.sql"
"${SQL[@]}" -e "select 1" >/dev/null 2>&1 || fail "cannot connect to MariaDB (MARIADB_ARGS='${MARIADB_ARGS:--uroot}', DB_NAME='$DB')"

found=$("${SQL[@]}" -e "$query")
if [[ -n "$found" ]]; then
  echo "$found" >&2
  fail "the accounts above come from the demo seed (they share a known password). Delete them, and never load backend/db/seed/jobhot.sql into production: use 'node scripts/production-schema.mjs'."
fi

admins=$("${SQL[@]}" -e "select count(*) from users where role = 'admin' and status = 'active'")
[[ "$admins" -ge 1 ]] || fail "there is no active administrator. Create the first one: dotnet JobHot.Api.dll admin create --email <you> (docs/first-admin.md)."

echo ">> ok: no demo-seed accounts; $admins active administrator(s)."
