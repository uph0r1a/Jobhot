#!/usr/bin/env bash
# Restore drill and restore for a bundle made by scripts/backup-offsite.sh (DEP-07; GO-04). Run it where the PRIVATE key is available: your own machine for the
# drill, the server (key copied there for the moment) for a real restore. Three steps, each of which stops the run when it fails:
#   1. the .sha256 next to the file (if there is one) must match, then gpg decrypts it with your private key,
#   2. the MANIFEST must be intact: every listed file has the recorded sha256, the dump has tables and its completion trailer, the files archive lists,
#   3. only without --verify-only: the uploaded files go back to RESTORE_FILES_DIR (refused when it is not empty, unless RESTORE_FILES_FORCE=1) and the
#      database is replaced by scripts/db-restore.sh, which asks for CONFIRM=<db name> and takes a safety copy first.
# Usage:   bash scripts/restore-offsite.sh --verify-only jobhot-20261215T020000Z.tar.gpg                      (the drill: touches nothing)
#          CONFIRM=jobhot RESTORE_FILES_DIR=/var/lib/docker/volumes/jobhot-prod_api-files/_data bash scripts/restore-offsite.sh jobhot-<stamp>.tar.gpg
# Environment: GNUPGHOME (your keyring with the private key; default ~/.gnupg), RESTORE_FILES_DIR, RESTORE_FILES_FORCE, CONFIRM, MARIADB_ARGS, DB_NAME, DB_EXEC (as in backup-offsite.sh)
set -euo pipefail
cd "$(dirname "$0")/.."
fail() { echo "RESTORE REFUSED: $*" >&2; exit 1; }
VERIFY=0; if [[ "${1:-}" == "--verify-only" ]]; then VERIFY=1; shift; fi
FILE="${1:-}"
[[ -n "$FILE" ]] || { echo "usage: [CONFIRM=<db>] bash scripts/restore-offsite.sh [--verify-only] <jobhot-<stamp>.tar.gpg>" >&2; exit 2; }
[[ -f "$FILE" ]] || fail "'$FILE' is not a file"
for tool in gpg tar gzip sha256sum; do command -v "$tool" >/dev/null || fail "$tool not found"; done
umask 077
TMPD="$(mktemp -d)"; trap 'rm -rf "$TMPD"' EXIT
if [[ -f "$FILE.sha256" ]]; then
  (cd "$(dirname "$FILE")" && sha256sum -c "$(basename "$FILE").sha256" >/dev/null 2>&1) || fail "the checksum of '$FILE' does not match its .sha256 file (damaged or altered)"
fi
gpg --batch --quiet --output "$TMPD/bundle.tar" --decrypt "$FILE" 2>"$TMPD/gpg.err" || fail "cannot decrypt '$FILE' (is the private key in GNUPGHOME?): $(tail -n 1 "$TMPD/gpg.err")"
mkdir "$TMPD/x"; tar -C "$TMPD/x" -xf "$TMPD/bundle.tar" || fail "the decrypted bundle is not a tar file"
[[ -f "$TMPD/x/MANIFEST" && "$(head -n 1 "$TMPD/x/MANIFEST")" == "jobhot-backup 1" ]] || fail "no MANIFEST (not a jobhot backup)"
[[ -f "$TMPD/x/db.sql.gz" ]] || fail "the bundle has no database dump"
grep '^sha256 ' "$TMPD/x/MANIFEST" | sed 's/^sha256 //' >"$TMPD/sums"
[[ -s "$TMPD/sums" ]] || fail "the MANIFEST lists no checksums"
(cd "$TMPD/x" && sha256sum -c "$TMPD/sums" >/dev/null 2>&1) || fail "a file in the bundle does not match the MANIFEST (damaged or altered)"
gzip -t "$TMPD/x/db.sql.gz" || fail "the dump is not a valid gzip file"
[[ "$(zcat "$TMPD/x/db.sql.gz" | grep -c '^CREATE TABLE' || true)" -ge 1 ]] || fail "the dump contains no tables"
[[ "$(zcat "$TMPD/x/db.sql.gz" | tail -n 5 | grep -c '^-- Dump completed' || true)" -ge 1 ]] || fail "the dump has no completion trailer"
has_files=0; [[ -f "$TMPD/x/files.tar.gz" ]] && has_files=1
if [[ $has_files -eq 1 ]]; then tar -tzf "$TMPD/x/files.tar.gz" >/dev/null || fail "the files archive is damaged"; fi
echo ">> bundle ok: $(grep '^created_utc=' "$TMPD/x/MANIFEST"), $(grep '^files_count=' "$TMPD/x/MANIFEST"), $(zcat "$TMPD/x/db.sql.gz" | grep -c '^CREATE TABLE') table(s)" >&2
if [[ $VERIFY -eq 1 ]]; then echo ">> --verify-only: nothing was restored" >&2; exit 0; fi

if [[ $has_files -eq 1 ]]; then
  dest="${RESTORE_FILES_DIR:-}"
  [[ -n "$dest" ]] || fail "set RESTORE_FILES_DIR (the uploaded-files directory, Storage__Path), or restore the database alone with scripts/db-restore.sh"
  mkdir -p "$dest"
  if [[ -n "$(ls -A "$dest")" && "${RESTORE_FILES_FORCE:-}" != "1" ]]; then fail "'$dest' is not empty; move it away or set RESTORE_FILES_FORCE=1"; fi
fi
if [[ -n "${DB_EXEC:-}" ]]; then
  mkdir -p "$TMPD/bin"
  for b in mariadb mariadb-dump; do
    cat >"$TMPD/bin/$b" <<WRAP
#!/usr/bin/env bash
exec $DB_EXEC bash -c 'MYSQL_PWD="\${MARIADB_ROOT_PASSWORD:-}" exec "\$@"' bash $b "\$@"
WRAP
    chmod 700 "$TMPD/bin/$b"
  done
  export PATH="$TMPD/bin:$PATH"
fi
bash scripts/db-restore.sh "$TMPD/x/db.sql.gz" || fail "the database restore did not finish (see above; the files were not touched)"
if [[ $has_files -eq 1 ]]; then tar -C "$dest" -xzf "$TMPD/x/files.tar.gz" && echo ">> uploaded files restored to $dest" >&2; fi
