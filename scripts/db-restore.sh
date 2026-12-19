#!/usr/bin/env bash
# Restore a backup made by scripts/db-backup.sh (DEP-09 `make restore`). It REPLACES the whole application database, so it is slow to start on purpose:
#   1. the file must pass its checks (checksum if there is one, valid gzip, tables present, finished dump, the database named in the file is DB_NAME),
#   2. you must name the database: CONFIRM=<db name> (or type it when a terminal is attached),
#   3. a safety copy of what is there now is taken first (tag pre-restore, never pruned), and its path is printed.
# Nothing in the database is touched unless 1 and 2 pass.
# Usage:   CONFIRM=jobhot bash scripts/db-restore.sh backups/jobhot-20261205T120000Z.sql.gz
# Options (environment): MARIADB_ARGS, DB_NAME, BACKUP_DIR as in db-backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { echo "RESTORE REFUSED: $*" >&2; exit 1; }
FILE="${1:-}"
[[ -n "$FILE" ]] || { echo "usage: CONFIRM=<db name> bash scripts/db-restore.sh <backup.sql.gz>" >&2; exit 2; }
[[ -f "$FILE" ]] || fail "'$FILE' is not a file"
read -r -a ARGS <<<"${MARIADB_ARGS:--uroot}"
DB="${DB_NAME:-jobhot}"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ ]] || fail "DB_NAME must be letters, digits and underscores"

if [[ -f "$FILE.sha256" ]]; then
  (cd "$(dirname "$FILE")" && sha256sum -c "$(basename "$FILE").sha256" >/dev/null 2>&1) || fail "the checksum of '$FILE' does not match its .sha256 file (damaged or altered)"
fi
gzip -t "$FILE" 2>/dev/null || fail "'$FILE' is not a valid gzip file (truncated?)"
[[ "$(zcat "$FILE" | grep -c '^CREATE TABLE' || true)" -ge 1 ]] || fail "'$FILE' contains no tables; it is not a database dump"
[[ "$(zcat "$FILE" | tail -n 5 | grep -c '^-- Dump completed' || true)" -ge 1 ]] || fail "'$FILE' has no completion trailer, the dump was cut short"
target=$(zcat "$FILE" | grep -m1 '^USE `' || true)
[[ "$target" == "USE \`$DB\`;" ]] || fail "'$FILE' is a dump of a different database (${target:-no USE line}); this run targets '$DB'"

mariadb "${ARGS[@]}" -N -e "select 1" >/dev/null 2>&1 || fail "cannot connect to MariaDB (MARIADB_ARGS='${MARIADB_ARGS:--uroot}')"
host=$(mariadb "${ARGS[@]}" -N -e "select @@hostname")
if [[ "${CONFIRM:-}" != "$DB" ]]; then
  [[ -t 0 ]] || fail "this replaces the whole '$DB' database on '$host'; run again with CONFIRM=$DB"
  read -r -p "This REPLACES database '$DB' on '$host' with '$FILE'. Type the database name to continue: " answer
  [[ "$answer" == "$DB" ]] || fail "not confirmed"
fi

safety=""
if [[ "$(mariadb "${ARGS[@]}" -N -e "select count(*) from information_schema.schemata where schema_name = '$DB'")" == "1" ]]; then
  safety=$(BACKUP_TAG=pre-restore bash scripts/db-backup.sh 2>/dev/null) || fail "could not take the safety copy, so nothing was changed"
  echo ">> safety copy of the current '$DB': $safety" >&2
fi

zcat "$FILE" | mariadb "${ARGS[@]}" --default-character-set=utf8mb4 ||
  { echo "RESTORE FAILED part-way. The database may be incomplete; the copy taken just before is: ${safety:-none (the database did not exist)}" >&2; exit 1; }

echo ">> restored '$DB' on '$host' from $FILE" >&2
for t in $(mariadb "${ARGS[@]}" -N -e "select table_name from information_schema.tables where table_schema = '$DB' order by table_name"); do
  echo "   $t: $(mariadb "${ARGS[@]}" -N -e "select count(*) from \`$DB\`.\`$t\`") rows" >&2
done
