#!/usr/bin/env bash
# Proves backup and restore round-trip (DEP-09; part of the restore drill of DEP-07). On a scratch server it: seeds the `jobhot` database (check-seed.sh, which
# DROPS it and refuses non-loopback hosts), backs it up, damages the database, then checks that every unsafe restore is refused and leaves the damage alone, and that the
# real restore brings back a database whose full dump is byte-identical to the original, Vietnamese text included.
# Usage:   bash scripts/check-backup.sh        (MARIADB_ARGS as in check-seed.sh)
set -euo pipefail
cd "$(dirname "$0")/.."

read -r -a ARGS <<<"${MARIADB_ARGS:--uroot}"
TMPD=$(mktemp -d)
trap 'rm -rf "$TMPD"' EXIT
export BACKUP_DIR="$TMPD/backups"
UTF8=(mariadb "${ARGS[@]}" --default-character-set=utf8mb4 -N -B)
fail() { echo "BACKUP CHECK FAILED: $*" >&2; exit 1; }
ok() { echo "ok   $*"; }
one() { "${UTF8[@]}" -e "$1"; }
fingerprint() { mariadb-dump "${ARGS[@]}" --skip-comments --skip-dump-date --routines --triggers --default-character-set=utf8mb4 --databases jobhot | sha256sum | cut -d' ' -f1; }
refused() { # refused "label" "text the message must contain" cmd...
  local label=$1 needle=$2 out rc=0; shift 2
  out=$("$@" 2>&1 </dev/null) || rc=$?
  [[ $rc -ne 0 && "$out" == *"$needle"* ]] || fail "$label: expected a refusal containing '$needle' (exit $rc): $out"
  ok "$label"
}

bash scripts/check-seed.sh >/dev/null
before=$(fingerprint)
want_hex=$(python3 -c "print('Công nghệ thông tin'.encode('utf-8').hex().upper())")

file=$(bash scripts/db-backup.sh 2>/dev/null)
[[ -s "$file" && -s "$file.sha256" ]] || fail "backup or its checksum file is missing"
[[ "$(stat -c %a "$file")" == "600" ]] || fail "backup file mode is $(stat -c %a "$file"), expected 600"
[[ "$(stat -c %a "$BACKUP_DIR")" == "700" ]] || fail "backup directory mode is $(stat -c %a "$BACKUP_DIR"), expected 700"
[[ "$(zcat "$file" | grep -c 'Công nghệ thông tin' || true)" -ge 1 ]] || fail "the Vietnamese text is not in the backup as UTF-8"
ok "backup written, verified, mode 600 in a 700 directory, Vietnamese intact"

# damage the live database, so a restore that silently did nothing would be noticed
one "delete from jobhot.jobs; update jobhot.categories set name = 'x' where id = (select min(id) from (select id from jobhot.categories) c); drop table jobhot.saved_jobs"
[[ "$(one 'select count(*) from jobhot.jobs')" == "0" ]] || fail "could not damage the test database"

refused "no CONFIRM and no terminal" "run again with CONFIRM=jobhot" bash scripts/db-restore.sh "$file"
CONFIRM=wrong refused "wrong CONFIRM" "run again with CONFIRM=jobhot" bash scripts/db-restore.sh "$file"
head -c 600 "$file" >"$TMPD/cut.sql.gz"
CONFIRM=jobhot refused "truncated file" "not a valid gzip" bash scripts/db-restore.sh "$TMPD/cut.sql.gz"
cp "$file" "$TMPD/tamper.sql.gz"; cp "$file.sha256" "$TMPD/tamper.sql.gz.sha256"; sed -i "s/$(basename "$file")/tamper.sql.gz/" "$TMPD/tamper.sql.gz.sha256"
zcat "$file" | sed 's/Công nghệ thông tin/Cong nghe thong tin/' | gzip >"$TMPD/tamper.sql.gz"
CONFIRM=jobhot refused "altered file (checksum)" "checksum" bash scripts/db-restore.sh "$TMPD/tamper.sql.gz"
echo "not a dump" | gzip >"$TMPD/junk.sql.gz"
CONFIRM=jobhot refused "gzip that is not a dump" "contains no tables" bash scripts/db-restore.sh "$TMPD/junk.sql.gz"
zcat "$file" | sed 's/`jobhot`/`otherdb`/g' | gzip >"$TMPD/other.sql.gz"
CONFIRM=jobhot refused "dump of another database" "different database" bash scripts/db-restore.sh "$TMPD/other.sql.gz"
CONFIRM=jobhot refused "missing file" "is not a file" bash scripts/db-restore.sh "$TMPD/nope.sql.gz"
[[ "$(one 'select count(*) from jobhot.jobs')" == "0" ]] || fail "a refused restore changed the database"
ok "every refused restore left the database untouched"

CONFIRM=jobhot bash scripts/db-restore.sh "$file" >/dev/null 2>"$TMPD/restore.log" || fail "the real restore failed: $(cat "$TMPD/restore.log")"
[[ "$(fingerprint)" == "$before" ]] || fail "the restored database is not identical to the original"
[[ "$(one "select count(*) from jobhot.categories where hex(name) = '$want_hex'")" == "1" ]] || fail "the Vietnamese text did not survive the restore byte for byte"
[[ "$(one 'select count(*) from jobhot.jobs')" == "10" && "$(one 'select count(*) from jobhot.saved_jobs')" == "4" ]] || fail "row counts differ after the restore"
ok "restore brings back a byte-identical database (full dump compared), Vietnamese included"
safety=("$BACKUP_DIR"/jobhot-pre-restore-*.sql.gz)
[[ -s "${safety[0]}" ]] || fail "no pre-restore safety copy was taken"
ok "a pre-restore safety copy of the damaged state was taken first"

# retention: KEEP applies to timestamp-named backups only
for _ in 1 2 3 4; do sleep 1; KEEP=2 bash scripts/db-backup.sh >/dev/null 2>&1; done
plain=("$BACKUP_DIR"/jobhot-[0-9]*.sql.gz)
[[ ${#plain[@]} -eq 2 ]] || fail "KEEP=2 left ${#plain[@]} timestamp-named backups"
[[ -s "${safety[0]}" && ! -e "${plain[0]}.sha256.sha256" ]] || fail "retention removed the pre-restore copy"
[[ "$(ls "$BACKUP_DIR"/*.sha256 | wc -l)" -eq 3 ]] || fail "checksum files do not match the kept backups"
ok "KEEP prunes old backups with their checksums and never the pre-restore copy"

echo ">> backup/restore ok"
