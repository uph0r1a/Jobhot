#!/usr/bin/env bash
# Off-server, encrypted, scheduled backup (DEP-07; GO-04). One run makes ONE encrypted bundle of the database AND the uploaded files (CVs and avatars live in
# Storage__Path: a restored database that points at files that are not there is broken), uploads it, and tells you when anything went wrong.
#   1. scripts/db-backup.sh makes the consistent, checked dump (so a cut-short dump never gets this far),
#   2. the uploaded-files directory is packed (BACKUP_FILES_DIR; empty means no files yet and is recorded as such in the manifest),
#   3. the bundle (db.sql.gz, files.tar.gz, MANIFEST with sha256 of each) is encrypted to a PUBLIC key with gpg: the server holds only the public key, so a
#      server that is broken into cannot read old backups; keep the private key off the server (a password manager and a printed copy),
#   4. the encrypted file and its .sha256 go to BACKUP_UPLOAD_CMD: any command, with {} where the file path goes (appended as the last argument when there is no {}),
#      e.g. "rclone copy {} remote:jobhot-backups/" or "rsync -e 'ssh -i /etc/jobhot/backup_key' {} backup@host:jobhot/";
#      BACKUP_VERIFY_CMD (optional, same convention, run once with the encrypted file) must then succeed, e.g. "rclone check ..." or a size comparison with the remote,
#   5. the newest BACKUP_KEEP_LOCAL encrypted bundles stay on this server, older ones are deleted (retention OFF the server is the storage's own lifecycle rule:
#      docs/runbook-backup.md).
# A backup that stays on this server is not a backup of this server: without BACKUP_UPLOAD_CMD the run refuses, unless BACKUP_ALLOW_LOCAL_ONLY=1.
# Alerts: any failure calls BACKUP_ALERT_CMD with the message as its last argument and pings BACKUP_PING_URL/fail; a success pings BACKUP_PING_URL. Use a
# dead-man's-switch service for the ping (healthchecks.io or similar) so that a run that never happened alerts you too.
# Usage:   sudo -E bash scripts/backup-offsite.sh            (reads /etc/jobhot/backup.env when it exists; see deploy/backup.env.example)
# Environment: BACKUP_GPG_PUBKEY (file with the public key; required), BACKUP_UPLOAD_CMD, BACKUP_VERIFY_CMD, BACKUP_ALERT_CMD, BACKUP_PING_URL, BACKUP_FILES_DIR,
#   BACKUP_OUT_DIR (/var/backups/jobhot), BACKUP_KEEP_LOCAL (3), BACKUP_ALLOW_LOCAL_ONLY, DB_EXEC (a command prefix that runs a command inside the db
#   container, e.g. "docker compose -p jobhot-prod -f /opt/jobhot/deploy/docker-compose.yml exec -T db"; MARIADB_ARGS stays -uroot), MARIADB_ARGS, DB_NAME, as in db-backup.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f "${BACKUP_ENV_FILE:-/etc/jobhot/backup.env}" ]] && { set -a; . "${BACKUP_ENV_FILE:-/etc/jobhot/backup.env}"; set +a; }

OUT="${BACKUP_OUT_DIR:-/var/backups/jobhot}"
KEEP="${BACKUP_KEEP_LOCAL:-3}"
DB="${DB_NAME:-jobhot}"
STAGE=""
LOGMSG=""
notify_fail() {
  local msg="$1"
  echo "BACKUP FAILED: $msg" >&2
  if [[ -n "${BACKUP_ALERT_CMD:-}" ]]; then
    read -r -a alert <<<"$BACKUP_ALERT_CMD"
    "${alert[@]}" "jobhot backup FAILED on $(hostname): $msg" || echo "(the alert command failed too)" >&2
  fi
  if [[ -n "${BACKUP_PING_URL:-}" ]]; then curl -fsS -m 15 --retry 2 -o /dev/null "${BACKUP_PING_URL%/}/fail" || echo "(the ping to ${BACKUP_PING_URL%/}/fail failed too)" >&2; fi
}
fail() { LOGMSG="$*"; exit 1; }
# run_with_file "<command words>" <file>: replaces {} with the file path, or appends the path when there is no {}
run_with_file() {
  local -a words out=(); local w found=0
  read -r -a words <<<"$1"
  for w in "${words[@]}"; do if [[ "$w" == *"{}"* ]]; then found=1; out+=("${w//\{\}/$2}"); else out+=("$w"); fi; done
  [[ $found -eq 1 ]] || out+=("$2")
  "${out[@]}"
}
cleanup() { local rc=$?; [[ -n "$STAGE" ]] && rm -rf "$STAGE"; if [[ $rc -ne 0 ]]; then notify_fail "${LOGMSG:-unexpected error (exit $rc)}"; fi; }
trap cleanup EXIT

[[ "$KEEP" =~ ^[0-9]+$ && "$KEEP" -ge 1 ]] || fail "BACKUP_KEEP_LOCAL must be a whole number, at least 1"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ ]] || fail "DB_NAME must be letters, digits and underscores"
[[ -n "${BACKUP_GPG_PUBKEY:-}" && -f "${BACKUP_GPG_PUBKEY}" ]] || fail "BACKUP_GPG_PUBKEY must name the file with the PUBLIC key (the backup is never written unencrypted)"
if [[ -z "${BACKUP_UPLOAD_CMD:-}" && "${BACKUP_ALLOW_LOCAL_ONLY:-}" != "1" ]]; then
  fail "BACKUP_UPLOAD_CMD is not set: a backup that stays on this server is not off-server (set BACKUP_ALLOW_LOCAL_ONLY=1 only for a drill)"
fi
for tool in gpg tar gzip sha256sum; do command -v "$tool" >/dev/null || fail "$tool not found"; done
umask 077
mkdir -p "$OUT"; chmod 700 "$OUT"
exec 9>"$OUT/.lock"
flock -n 9 || fail "another backup is already running (lock $OUT/.lock)"
STAGE="$(mktemp -d "$OUT/.stage.XXXXXX")"

# A database client inside the db container: wrappers first on PATH, so scripts/db-backup.sh needs no change.
if [[ -n "${DB_EXEC:-}" ]]; then
  mkdir -p "$STAGE/bin"
  # the root password is read INSIDE the container (MARIADB_ROOT_PASSWORD of the db service), so it never appears in this host's process list or env files
  for b in mariadb mariadb-dump; do
    cat >"$STAGE/bin/$b" <<WRAP
#!/usr/bin/env bash
exec $DB_EXEC bash -c 'MYSQL_PWD="\${MARIADB_ROOT_PASSWORD:-}" exec "\$@"' bash $b "\$@"
WRAP
    chmod 700 "$STAGE/bin/$b"
  done
  export PATH="$STAGE/bin:$PATH"
fi

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
work="$STAGE/bundle"; mkdir -p "$work"
dump="$(BACKUP_DIR="$STAGE/dump" KEEP=1 bash scripts/db-backup.sh 2>/dev/null)" || fail "the database dump failed (run scripts/db-backup.sh by hand to see why)"
[[ -s "$dump" ]] || fail "the database dump is empty"
cp "$dump" "$work/db.sql.gz"

files_count=0
if [[ -n "${BACKUP_FILES_DIR:-}" ]]; then
  [[ -d "$BACKUP_FILES_DIR" ]] || fail "BACKUP_FILES_DIR '$BACKUP_FILES_DIR' is not a directory"
  files_count="$(find "$BACKUP_FILES_DIR" -type f | wc -l | tr -d ' ')"
  tar -C "$BACKUP_FILES_DIR" -czf "$work/files.tar.gz" . || fail "packing the uploaded files failed"
else
  : >"$work/files.tar.gz.absent"
fi
{
  echo "jobhot-backup 1"
  echo "created_utc=$stamp"
  echo "database=$DB"
  echo "files_count=$files_count"
  echo "files_included=$([[ -n "${BACKUP_FILES_DIR:-}" ]] && echo yes || echo no)"
  (cd "$work" && sha256sum db.sql.gz $([[ -f files.tar.gz ]] && echo files.tar.gz)) | sed 's/^/sha256 /'
} >"$work/MANIFEST"
rm -f "$work/files.tar.gz.absent"
tar -C "$work" -cf "$STAGE/bundle.tar" MANIFEST db.sql.gz $([[ -f "$work/files.tar.gz" ]] && echo files.tar.gz)

export GNUPGHOME="$STAGE/gnupg"; mkdir -m 700 "$GNUPGHOME"
gpg --batch --quiet --import "$BACKUP_GPG_PUBKEY" 2>/dev/null || fail "BACKUP_GPG_PUBKEY is not a valid public key file"
fpr="$(gpg --batch --with-colons --list-keys 2>/dev/null | awk -F: '$1=="fpr"{print $10; exit}')"
[[ -n "$fpr" ]] || fail "no key found in BACKUP_GPG_PUBKEY"
if gpg --batch --with-colons --list-secret-keys 2>/dev/null | grep -q '^sec'; then fail "BACKUP_GPG_PUBKEY contains a PRIVATE key: the server must only hold the public one"; fi
enc="$OUT/jobhot-$stamp.tar.gpg"
gpg --batch --yes --quiet --trust-model always --compress-algo none --recipient "$fpr" --output "$enc" --encrypt "$STAGE/bundle.tar" || fail "encryption failed"
[[ -s "$enc" ]] || fail "the encrypted file is empty"
(cd "$OUT" && sha256sum "$(basename "$enc")" >"$(basename "$enc").sha256")

if [[ -n "${BACKUP_UPLOAD_CMD:-}" ]]; then
  for f in "$enc" "$enc.sha256"; do run_with_file "$BACKUP_UPLOAD_CMD" "$f" || fail "the upload of $(basename "$f") failed"; done
  if [[ -n "${BACKUP_VERIFY_CMD:-}" ]]; then
    run_with_file "$BACKUP_VERIFY_CMD" "$enc" || fail "the check of the uploaded copy failed (BACKUP_VERIFY_CMD)"
  fi
else
  echo "(local only: BACKUP_ALLOW_LOCAL_ONLY=1)" >&2
fi

shopt -s nullglob
old=("$OUT"/jobhot-[0-9]*.tar.gpg)
for ((i = 0; i < ${#old[@]} - KEEP; i++)); do rm -f "${old[i]}" "${old[i]}.sha256"; done

if [[ -n "${BACKUP_PING_URL:-}" ]]; then curl -fsS -m 15 --retry 2 -o /dev/null "${BACKUP_PING_URL%/}" || echo "(the success ping failed; check BACKUP_PING_URL)" >&2; fi
echo ">> backup ok: $enc ($(du -h "$enc" | cut -f1), key $fpr, $files_count uploaded file(s))" >&2
echo "$enc"
