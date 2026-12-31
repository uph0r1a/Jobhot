#!/usr/bin/env bash
# Seed gate (GO-09; NEW-97, NEW-98, NEW-110). Imports the COMMITTED backend/db/seed/jobhot.sql exactly as a fresh clone would — one plain
# `mariadb < file`, with the worst-case client charset (latin1, the stock default on Debian/Ubuntu) — and then asserts what landed:
#   * the import exits 0 and every table has its expected row count,
#   * Vietnamese text is stored as proper UTF-8 (exact bytes) and nothing is double-encoded,
#   * known jobs carry their known values (a missing/extra column value shifts everything after it, which this catches).
# DESTRUCTIVE: drops and recreates the `jobhot` database. Scratch server only (CI service container or a local scratch MariaDB).
# Usage:   bash scripts/check-seed.sh
# Remote:  MARIADB_ARGS="-h127.0.0.1 -P3306 -uroot -psecret" bash scripts/check-seed.sh   (loopback only unless ALLOW_REMOTE_SEED_CHECK=1)
set -euo pipefail
cd "$(dirname "$0")/.."

read -r -a ARGS <<<"${MARIADB_ARGS:--uroot}"
for ((i = 0; i < ${#ARGS[@]}; i++)); do
  host=""
  case "${ARGS[i]}" in
    -h) host="${ARGS[i + 1]:-}" ;;
    -h?*) host="${ARGS[i]#-h}" ;;
    --host=*) host="${ARGS[i]#--host=}" ;;
  esac
  if [[ -n "$host" && "$host" != "localhost" && "$host" != "127.0.0.1" && "$host" != "::1" && "${ALLOW_REMOTE_SEED_CHECK:-}" != "1" ]]; then
    echo "refusing to drop the jobhot database on '$host' (set ALLOW_REMOTE_SEED_CHECK=1 if that really is a scratch server)" >&2
    exit 1
  fi
done

STOCK=(mariadb "${ARGS[@]}" --default-character-set=latin1) # what a new developer's client does
UTF8=(mariadb "${ARGS[@]}" --default-character-set=utf8mb4 -N -B)
"${UTF8[@]}" -e "select 1" >/dev/null 2>&1 || { echo "cannot connect to MariaDB (MARIADB_ARGS='${MARIADB_ARGS:--uroot}'); local scratch: bash scripts/bootstrap-container.sh" >&2; exit 1; }

fail() { echo "SEED CHECK FAILED: $*" >&2; exit 1; }
one() { "${UTF8[@]}" -e "$1"; }

"${UTF8[@]}" -e "DROP DATABASE IF EXISTS jobhot"
"${STOCK[@]}" <backend/db/seed/jobhot.sql || fail "backend/db/seed/jobhot.sql did not import cleanly (a statement was rejected)"

expect_count() { local got; got=$(one "select count(*) from jobhot.$1"); [[ "$got" == "$2" ]] || fail "$1 has $got rows, expected $2"; }
expect_count users 14
expect_count categories 16
expect_count jobs 10
expect_count applications 6
expect_count saved_jobs 4
expect_count talent_pool 6
expect_count site_ratings 4

# Vietnamese round trip, checked on the stored bytes rather than on what a terminal happens to display.
want_hex=$(python3 -c "print('Công nghệ thông tin'.encode('utf-8').hex().upper())")
[[ "$(one "select count(*) from jobhot.categories where hex(name) = '$want_hex'")" == "1" ]] || fail "category 'Công nghệ thông tin' is not stored as UTF-8 (double-encoded by a latin1 client?)"
# 'Ã' (C383) followed by another Latin-1 byte is the signature of UTF-8 read as latin1 and encoded again.
bad=$(one "select (select count(*) from jobhot.categories where hex(name) like '%C383C2%') + (select count(*) from jobhot.jobs where hex(title) like '%C383C2%' or hex(company) like '%C383C2%' or hex(description) like '%C383C2%') + (select count(*) from jobhot.users where hex(full_name) like '%C383C2%')")
[[ "$bad" == "0" ]] || fail "$bad rows contain double-encoded text"

# Columns must not have shifted: the short seed rows once pushed `applicants`, `deadline` and `status` into each other's place.
[[ "$(one "select concat(status,'|',applicants,'|',datediff(deadline, curdate())) from jobhot.jobs where id = 9")" == "closed|22|55" ]] || fail "job 9 is not closed|22|closing in 55 days (columns shifted?)"
[[ "$(one "select concat(status,'|',applicants,'|',datediff(deadline, curdate())) from jobhot.jobs where id = 7")" == "active|14|45" ]] || fail "job 7 is not active|14|closing in 45 days (columns shifted?)"
# NEW-107: the deadlines count from the day of the import, so a fresh clone always shows open postings.
[[ "$(one "select count(*) from jobhot.jobs where status = 'active' and deadline >= curdate() + interval 14 day")" == "9" ]] || fail "not every active seed posting is open for at least two weeks"
[[ "$(one "select count(*) from jobhot.jobs where deadline is null or created_at is null")" == "0" ]] || fail "a job has no deadline or created_at"
# A job inserted without a status must wait for moderation (NEW-44, GO-08): the column default is 'pending', never 'active'.
[[ "$(one "select column_default from information_schema.columns where table_schema = 'jobhot' and table_name = 'jobs' and column_name = 'status'" | tr -d "'\"")" == "pending" ]] || fail "jobs.status does not default to pending (a job inserted without a status would skip moderation)"

# NEW-100: a second import changes nothing and brings nothing back; the teardown script then allows a fresh one.
one "set foreign_key_checks=0; delete from jobhot.users where id = 14"
"${STOCK[@]}" <backend/db/seed/jobhot.sql >/dev/null || fail "a second import of the seed failed"
expect_count users 13
expect_count jobs 10
"${UTF8[@]}" <backend/db/seed/reset-db.sql || fail "reset-db.sql failed"
"${STOCK[@]}" <backend/db/seed/jobhot.sql >/dev/null || fail "the import after reset-db.sql failed"
expect_count users 14

echo ">> seed ok: users=14 categories=16 jobs=10 applications=6 saved_jobs=4 talent_pool=6 site_ratings=4; Vietnamese stored as UTF-8 (imported with a latin1 client)"
