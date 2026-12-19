#!/usr/bin/env bash
# Logical backup of the application database (DEP-09 `make backup`). The off-server, encrypted, scheduled bundle with the uploaded files is scripts/backup-offsite.sh (DEP-07), which calls this script.
# Writes backups/<db>-<UTC stamp>.sql.gz (+ .sha256), mode 600 in a mode 700 directory, then checks the file before it counts: valid gzip, has tables, has the
# trailer mariadb-dump writes only when it finished. Keeps the newest KEEP timestamp-named backups; tagged ones (pre-restore) are never pruned.
# The file holds personal data and password hashes: copy it off the server and encrypt it (DEP-07), never commit or e-mail it. /backups/ is git-ignored.
# Usage:   bash scripts/db-backup.sh            prints the path of the new file on stdout, messages on stderr
# Options (environment): MARIADB_ARGS ("-uroot" by default; prefer --defaults-extra-file=... over -p, which shows in `ps`), DB_NAME (jobhot), BACKUP_DIR (backups), KEEP (14), BACKUP_TAG
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { echo "BACKUP FAILED: $*" >&2; exit 1; }
read -r -a ARGS <<<"${MARIADB_ARGS:--uroot}"
DB="${DB_NAME:-jobhot}"
DIR="${BACKUP_DIR:-backups}"
KEEP="${KEEP:-14}"
TAG="${BACKUP_TAG:-}"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ ]] || fail "DB_NAME must be letters, digits and underscores"
[[ "$KEEP" =~ ^[0-9]+$ && "$KEEP" -ge 1 ]] || fail "KEEP must be a whole number, at least 1"
[[ -z "$TAG" || "$TAG" =~ ^[A-Za-z][A-Za-z0-9-]*$ ]] || fail "BACKUP_TAG must start with a letter and use letters, digits and dashes"
command -v mariadb-dump >/dev/null || fail "mariadb-dump not found (apt install mariadb-client)"
mariadb "${ARGS[@]}" -N -e "select 1" >/dev/null 2>&1 || fail "cannot connect to MariaDB (MARIADB_ARGS='${MARIADB_ARGS:--uroot}')"
[[ "$(mariadb "${ARGS[@]}" -N -e "select count(*) from information_schema.schemata where schema_name = '$DB'")" == "1" ]] || fail "database '$DB' does not exist on this server"

umask 077
mkdir -p "$DIR"
chmod 700 "$DIR"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="$DIR/$DB${TAG:+-$TAG}-$stamp.sql.gz"
tmp="$file.partial"
[[ ! -e "$file" ]] || fail "$file already exists (two backups in the same second?)"
trap 'rm -f "$tmp"' EXIT

# --single-transaction: a consistent snapshot without locking the site; --databases puts CREATE DATABASE and USE in the file, so a restore needs no setup.
mariadb-dump "${ARGS[@]}" --single-transaction --routines --triggers --events --default-character-set=utf8mb4 --databases "$DB" | gzip -9 >"$tmp" ||
  fail "mariadb-dump did not finish (the partial file was removed)"
gzip -t "$tmp" || fail "the dump is not a valid gzip file"
[[ "$(zcat "$tmp" | grep -c '^CREATE TABLE' || true)" -ge 1 ]] || fail "the dump contains no tables"
[[ "$(zcat "$tmp" | tail -n 5 | grep -c '^-- Dump completed' || true)" -ge 1 ]] || fail "the dump has no completion trailer (it was cut short)"

mv "$tmp" "$file"
(cd "$DIR" && sha256sum "$(basename "$file")" >"$(basename "$file").sha256")

if [[ -z "$TAG" ]]; then
  shopt -s nullglob
  old=("$DIR/$DB"-[0-9]*.sql.gz) # timestamps sort alphabetically, oldest first
  for ((i = 0; i < ${#old[@]} - KEEP; i++)); do rm -f "${old[i]}" "${old[i]}.sha256"; done
fi

echo ">> backup written: $file ($(du -h "$file" | cut -f1)); copy it off this server and encrypt it: scripts/backup-offsite.sh does both (DEP-07)" >&2
echo "$file"
