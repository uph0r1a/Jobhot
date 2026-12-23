#!/usr/bin/env bash
# Tests scripts/backup-offsite.sh and scripts/restore-offsite.sh with stand-in mariadb, mariadb-dump and curl and a throw-away gpg key (DEP-07; GO-04).
# It proves the logic around the dump: bundle contents, encryption to a public key only, upload and verify hooks, alerts and pings, local retention,
# refusals, and a restore drill (checksum, tampering, wrong key, non-empty target). It does NOT prove the real dump or restore: scripts/check-backup.sh does that
# against MariaDB, and the drill in docs/runbook-backup.md does it on the real server. Needs: bash, gpg, tar, gzip, sha256sum.
# Usage: bash scripts/backup-offsite.test.sh
set -uo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
pass=0; failn=0
ok() { echo "ok   $*"; pass=$((pass + 1)); }
bad() { echo "FAIL $*"; failn=$((failn + 1)); }
expect() { local label=$1; shift; if "$@" >/dev/null 2>&1; then ok "$label"; else bad "$label"; fi; }
expect_not() { local label=$1; shift; if "$@" >/dev/null 2>&1; then bad "$label"; else ok "$label"; fi; }
# refused <label> <text the message must contain> <command...>: fails when the command succeeds or refuses for another reason
refused() { local label=$1 needle=$2 out rc=0; shift 2; out="$("$@" 2>&1 </dev/null)" || rc=$?; if [[ $rc -ne 0 && "$out" == *"$needle"* ]]; then ok "$label"; else bad "$label (exit $rc): $out"; fi; }

STUB="$T/stub"; mkdir -p "$STUB"
cat >"$STUB/mariadb" <<'S'
#!/usr/bin/env bash
args="$*"; echo "${STUB_VIA_EXEC:+via-exec }$args" >>"$STUB_LOG"
if [[ "$args" == *" -e "* || "$args" == *"-N -e"* ]]; then
  case "$args" in
    *schemata*) echo 1 ;; *"select 1"*) echo 1 ;; *"@@hostname"*) echo stubhost ;; *information_schema.tables*) echo users ;; *"count("*) echo 3 ;;
  esac
  exit 0
fi
cat >>"$STUB_RESTORED"
S
cat >"$STUB/mariadb-dump" <<'S'
#!/usr/bin/env bash
[[ -z "${STUB_DUMP_FAIL:-}" ]] || exit 1
cat <<'D'
-- MariaDB dump
CREATE DATABASE /*!32312 IF NOT EXISTS*/ `jobhot`;
USE `jobhot`;
CREATE TABLE `users` (id int);
INSERT INTO `users` VALUES (1,'Công nghệ thông tin SECRETMARKER');
-- Dump completed on 2026-12-15
D
S
cat >"$STUB/curl" <<'S'
#!/usr/bin/env bash
echo "${@: -1}" >>"$STUB_PINGS"
S
chmod +x "$STUB"/*
export STUB_LOG="$T/stub.log" STUB_RESTORED="$T/restored.sql" STUB_PINGS="$T/pings"
: >"$STUB_LOG"; : >"$STUB_PINGS"
export PATH="$STUB:$PATH"

# keys: the server's keyring gets only the public key; the restore keyring has the private one
PRIV="$T/gpg-priv"; mkdir -m 700 "$PRIV"
GNUPGHOME="$PRIV" gpg --batch --quiet --pinentry-mode loopback --passphrase '' --quick-generate-key "jobhot-test <t@example.invalid>" default default never 2>/dev/null
GNUPGHOME="$PRIV" gpg --batch --armor --export t@example.invalid >"$T/pub.asc"
OTHER="$T/gpg-other"; mkdir -m 700 "$OTHER"
GNUPGHOME="$OTHER" gpg --batch --quiet --pinentry-mode loopback --passphrase '' --quick-generate-key "other <o@example.invalid>" default default never 2>/dev/null
GNUPGHOME="$PRIV" gpg --batch --armor --export-secret-keys t@example.invalid >"$T/secret.asc"
[[ -s "$T/pub.asc" ]] || { echo "could not create a test key (is gpg working?)"; exit 2; }

FILES="$T/files"; mkdir -p "$FILES/cv"; echo "cv one" >"$FILES/cv/a.pdf"; echo "avatar" >"$FILES/b.png"
REMOTE="$T/remote"; mkdir "$REMOTE"
run_backup() { BACKUP_ENV_FILE=/nonexistent BACKUP_OUT_DIR="$T/out" BACKUP_GPG_PUBKEY="$T/pub.asc" BACKUP_FILES_DIR="$FILES" BACKUP_UPLOAD_CMD="cp -t $REMOTE" "$@" bash scripts/backup-offsite.sh; }
runb() { env BACKUP_ENV_FILE=/nonexistent BACKUP_OUT_DIR="$T/out" BACKUP_GPG_PUBKEY="$T/pub.asc" BACKUP_FILES_DIR="$FILES" BACKUP_UPLOAD_CMD="cp -t $REMOTE" "$@" bash scripts/backup-offsite.sh; }

# 1. a good run
bundle="$(runb BACKUP_PING_URL=https://ping.example/uuid 2>"$T/err1")"; rc=$?
[[ $rc -eq 0 && -f "$bundle" ]] && ok "a run makes one encrypted bundle" || { bad "a run makes one encrypted bundle: $(cat "$T/err1")"; }
expect "the bundle and its checksum are on the 'remote'" test -f "$REMOTE/$(basename "$bundle")" -a -f "$REMOTE/$(basename "$bundle").sha256"
expect "the remote copy is identical to the local one" cmp "$bundle" "$REMOTE/$(basename "$bundle")"
expect_not "the encrypted file holds no readable dump (no table text, no row text)" grep -aqE "CREATE TABLE|SECRETMARKER" "$bundle"
[[ "$(stat -c %a "$bundle")" == "600" ]] && ok "the bundle is mode 600" || bad "the bundle is mode 600"
[[ "$(tail -n 1 "$T/pings")" == "https://ping.example/uuid" ]] && ok "a success pings the dead-man's-switch URL" || bad "a success pings the URL ($(cat "$T/pings"))"
expect "no staging directory is left behind" bash -c "! ls -A '$T/out' | grep -q '^\.stage'"

# 2. the server keyring never learns a private key, and the bundle needs the private one
expect_not "the public-key-only keyring cannot decrypt" env GNUPGHOME="$OTHER" gpg --batch --quiet --decrypt "$bundle"
expect "--verify-only passes with the private key (files and database listed, nothing restored)" env GNUPGHOME="$PRIV" bash scripts/restore-offsite.sh --verify-only "$bundle"
expect_not "--verify-only refuses with the wrong key" env GNUPGHOME="$OTHER" bash scripts/restore-offsite.sh --verify-only "$bundle"

# 3. tampering and damage
cp "$bundle" "$T/tampered.tar.gpg"; cp "$bundle.sha256" "$T/tampered.tar.gpg.sha256"; printf 'x' | dd of="$T/tampered.tar.gpg" bs=1 seek=200 conv=notrunc 2>/dev/null
refused "a changed byte fails the checksum" "checksum" env GNUPGHOME="$PRIV" bash scripts/restore-offsite.sh --verify-only "$T/tampered.tar.gpg"
cp "$bundle" "$T/wrongsum.tar.gpg"; echo "0000000000000000000000000000000000000000000000000000000000000000  wrongsum.tar.gpg" >"$T/wrongsum.tar.gpg.sha256"
refused "an intact file with a wrong .sha256 is refused" "checksum" env GNUPGHOME="$PRIV" bash scripts/restore-offsite.sh --verify-only "$T/wrongsum.tar.gpg"
rm -f "$T/tampered.tar.gpg.sha256"
expect_not "a changed byte fails decryption or the manifest even without the checksum file" env GNUPGHOME="$PRIV" bash scripts/restore-offsite.sh --verify-only "$T/tampered.tar.gpg"

# 3b. a bundle that decrypts fine but whose manifest does not match its files (built by hand, encrypted to the same public key)
mkdir "$T/bad"; tar -xOf <(env GNUPGHOME="$PRIV" gpg --batch --quiet --decrypt "$bundle") db.sql.gz >"$T/bad/db.sql.gz" 2>/dev/null
env GNUPGHOME="$PRIV" gpg --batch --quiet --decrypt "$bundle" 2>/dev/null | tar -xO MANIFEST | sed 's/^sha256 [0-9a-f]\{64\}  db.sql.gz/sha256 1111111111111111111111111111111111111111111111111111111111111111  db.sql.gz/' >"$T/bad/MANIFEST"
tar -C "$T/bad" -cf "$T/bad.tar" MANIFEST db.sql.gz
GNUPGHOME="$PRIV" gpg --batch --yes --quiet --trust-model always --recipient t@example.invalid --output "$T/bad.tar.gpg" --encrypt "$T/bad.tar"
refused "a manifest that does not match its files is refused" "MANIFEST" env GNUPGHOME="$PRIV" bash scripts/restore-offsite.sh --verify-only "$T/bad.tar.gpg"

# 4. a full restore
DEST="$T/restored-files"; : >"$STUB_RESTORED"
expect "a restore puts the database back and the files in place" env GNUPGHOME="$PRIV" CONFIRM=jobhot RESTORE_FILES_DIR="$DEST" BACKUP_DIR="$T/restore-safety" bash scripts/restore-offsite.sh "$bundle"
expect "the stand-in database received the dump" grep -q "SECRETMARKER" "$STUB_RESTORED"
expect "the files came back unchanged" bash -c "cmp '$FILES/cv/a.pdf' '$DEST/cv/a.pdf' && cmp '$FILES/b.png' '$DEST/b.png'"
refused "a restore into a non-empty directory is refused" "is not empty" env GNUPGHOME="$PRIV" CONFIRM=jobhot RESTORE_FILES_DIR="$DEST" BACKUP_DIR="$T/restore-safety2" bash scripts/restore-offsite.sh "$bundle"
refused "a restore without RESTORE_FILES_DIR is refused" "set RESTORE_FILES_DIR" env GNUPGHOME="$PRIV" CONFIRM=jobhot bash scripts/restore-offsite.sh "$bundle"
expect "RESTORE_FILES_FORCE=1 allows a non-empty directory" env GNUPGHOME="$PRIV" CONFIRM=jobhot RESTORE_FILES_DIR="$DEST" RESTORE_FILES_FORCE=1 BACKUP_DIR="$T/restore-safety3" bash scripts/restore-offsite.sh "$bundle"

# 5. refusals and alerts
alertlog="$T/alerts"; cat >"$T/alert.sh" <<S
#!/usr/bin/env bash
echo "\${@: -1}" >>"$alertlog"
S
chmod +x "$T/alert.sh"; : >"$alertlog"; : >"$STUB_PINGS"
expect_not "no upload command: refused" env -u BACKUP_UPLOAD_CMD BACKUP_ENV_FILE=/nonexistent BACKUP_OUT_DIR="$T/out" BACKUP_GPG_PUBKEY="$T/pub.asc" bash scripts/backup-offsite.sh
expect "no upload command is allowed for a drill with BACKUP_ALLOW_LOCAL_ONLY=1" env -u BACKUP_UPLOAD_CMD BACKUP_ALLOW_LOCAL_ONLY=1 BACKUP_ENV_FILE=/nonexistent BACKUP_OUT_DIR="$T/out" BACKUP_GPG_PUBKEY="$T/pub.asc" bash scripts/backup-offsite.sh
expect_not "a missing public key: refused" env BACKUP_ENV_FILE=/nonexistent BACKUP_OUT_DIR="$T/out" BACKUP_UPLOAD_CMD="cp -t $REMOTE" bash scripts/backup-offsite.sh
expect_not "a private key where the public one belongs: refused" env BACKUP_ENV_FILE=/nonexistent BACKUP_OUT_DIR="$T/out" BACKUP_GPG_PUBKEY="$T/secret.asc" BACKUP_UPLOAD_CMD="cp -t $REMOTE" bash scripts/backup-offsite.sh
expect_not "a failing upload fails the run" runb BACKUP_UPLOAD_CMD="false" BACKUP_ALERT_CMD="$T/alert.sh" BACKUP_PING_URL=https://ping.example/uuid
grep -q "upload of" "$alertlog" && ok "the alert command is told why" || bad "the alert command is told why ($(cat "$alertlog"))"
[[ "$(tail -n 1 "$T/pings")" == "https://ping.example/uuid/fail" ]] && ok "a failure pings the /fail URL" || bad "a failure pings /fail ($(cat "$T/pings"))"
: >"$alertlog"
expect_not "a failing dump fails the run" runb STUB_DUMP_FAIL=1 BACKUP_ALERT_CMD="$T/alert.sh"
grep -q "database dump failed" "$alertlog" && ok "a failing dump is reported" || bad "a failing dump is reported ($(cat "$alertlog"))"
: >"$alertlog"
expect_not "a failing verify command fails the run" runb BACKUP_VERIFY_CMD="false" BACKUP_ALERT_CMD="$T/alert.sh"
grep -q "check of the uploaded copy" "$alertlog" && ok "a failed check of the remote copy is reported" || bad "a failed check of the remote copy is reported"
expect_not "a missing files directory fails the run" runb BACKUP_FILES_DIR="$T/nope"

# 5b. the {} placeholder puts the file where the command wants it (destination last, as rclone, rsync and scp do)
rm -rf "$T/remote2"; mkdir "$T/remote2"
runb BACKUP_UPLOAD_CMD="cp {} $T/remote2/" >/dev/null 2>&1
[[ "$(ls "$T/remote2" | wc -l)" == "2" ]] && ok "{} is replaced by the file path (bundle and checksum both uploaded)" || bad "{} is replaced by the file path ($(ls "$T/remote2"))"

# 6. local retention keeps the newest ones only
rm -rf "$T/out"
for i in 1 2 3 4; do runb BACKUP_KEEP_LOCAL=2 >/dev/null 2>&1; sleep 1; done
[[ "$(ls "$T/out"/jobhot-*.tar.gpg | wc -l)" == "2" ]] && ok "only the newest BACKUP_KEEP_LOCAL bundles stay" || bad "only the newest 2 stay ($(ls "$T/out"))"

# 7. the database client can live inside a container (DB_EXEC)
: >"$STUB_LOG"
runb DB_EXEC="env STUB_VIA_EXEC=1 PATH=$STUB:/usr/bin:/bin" >/dev/null 2>&1
grep -q "via-exec" "$STUB_LOG" && ok "DB_EXEC sends the database client through the given command" || bad "DB_EXEC sends the database client through the given command"

# 7b. the unit files and the example env file agree with the script
expect "the systemd service runs scripts/backup-offsite.sh" grep -q "scripts/backup-offsite.sh" deploy/systemd/jobhot-backup.service
expect "the timer starts that service and catches up a missed run" bash -c "grep -q 'Persistent=true' deploy/systemd/jobhot-backup.timer && grep -q 'OnCalendar=' deploy/systemd/jobhot-backup.timer"
for v in BACKUP_GPG_PUBKEY BACKUP_UPLOAD_CMD BACKUP_VERIFY_CMD BACKUP_ALERT_CMD BACKUP_PING_URL BACKUP_FILES_DIR BACKUP_OUT_DIR BACKUP_KEEP_LOCAL DB_EXEC; do
  expect "deploy/backup.env.example names $v" grep -q "$v" deploy/backup.env.example
done

expect "deploy/backup.env.example can be sourced by bash and gives the commands as words, with DB_EXEC carrying the env file and a tag (compose reads the whole file, even for exec)" bash -c "set -a; . deploy/backup.env.example; [[ \"\$BACKUP_UPLOAD_CMD\" == *'{}'* && \"\$DB_EXEC\" == *docker\\ compose*--env-file*exec\\ -T\\ db && \"\$DB_EXEC\" == *JOBHOT_TAG=* ]]"

# 8. no files directory: the bundle says so
bundle2="$(runb BACKUP_FILES_DIR= 2>/dev/null)"
expect "a run without BACKUP_FILES_DIR still verifies" env GNUPGHOME="$PRIV" bash scripts/restore-offsite.sh --verify-only "$bundle2"
env GNUPGHOME="$PRIV" gpg --batch --quiet --decrypt "$bundle2" 2>/dev/null | tar -xO MANIFEST 2>/dev/null | grep -q "files_included=no" && ok "the manifest records that no files were included" || bad "the manifest records that no files were included"

echo
echo "$pass passed, $failn failed"
[[ $failn -eq 0 ]]
