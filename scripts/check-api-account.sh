#!/usr/bin/env bash
# DEP-06: the API's database account on a disposable stack. Migrates the PRODUCTION schema plus every patch into a throw-away `jobhot` database on the LOCAL
# MariaDB (root over the unix socket, same path as deploy/migrate/migrate.sh), creates the account exactly as the deploy does (SELECT, INSERT, UPDATE, DELETE
# on jobhot), and then runs, AS THAT ACCOUNT, the statements of each write flow the EF repositories issue: registration (user, employer, avatar file,
# owner back-fill), profile files (two file rows, user links), job and application (insert, approve, apply, duplicate refused, CV copied), password reset
# (open, wrong guess, verify, consume, set password), admin changes (user, job, category, audit row, deletes and the cascades they trigger). It also proves
# that every table is readable and writable with those four grants and that nothing beyond DML works.
# Limits: this is the SQL shape of the repositories written by hand, not the SQL EF Core generates. The real repositories run as this account in
# backend/tests/JobHot.Infrastructure.Tests/ApiAccountFlowsTests.cs, which needs the .NET SDK (JOBHOT_TEST_API_DB, printed at the end).
# Usage: bash scripts/check-api-account.sh      (skips without a local MariaDB; DROPS the database `jobhot`: LOCAL SCRATCH ONLY)
set -uo pipefail
cd "$(dirname "$0")/.."
MDB=(mariadb -uroot --default-character-set=utf8mb4)
"${MDB[@]}" -e "select 1" >/dev/null 2>&1 || { echo "skip: no local MariaDB as root"; exit 0; }
APP_USER=jobhot_api; APP_PW="${API_ACCOUNT_PASSWORD:-Dep06-$(head -c 9 /dev/urandom | base64 | tr -d '/+=')}"
SOCK="${MARIADB_SOCKET:-/run/mysqld/mysqld.sock}"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT; PASS=0; FAIL=0
ok() { PASS=$((PASS+1)); echo "ok   $1"; }; bad() { FAIL=$((FAIL+1)); echo "FAIL $1"; }
mkdir -p "$W/m/patches"; cp deploy/migrate/schema.sql "$W/m/"; cp backend/db/*.sql "$W/m/patches/"
"${MDB[@]}" -e "DROP DATABASE IF EXISTS jobhot"
MARIADB_USER="$APP_USER" MARIADB_PASSWORD="$APP_PW" MARIADB_ROOT_PASSWORD=unused MIGRATE_DIR="$W/m" DB_HOST=localhost MIGRATE_CLIENT_ARGS="-S $SOCK" \
  bash deploy/migrate/migrate.sh >"$W/migrate.log" 2>&1 && ok "the production schema and every patch are applied and the account is created" || { bad "migrate failed: $(tail -5 "$W/migrate.log")"; echo "$PASS passed, $FAIL failed"; exit 1; }

app() { MYSQL_PWD="$APP_PW" mariadb -S "$SOCK" -u"$APP_USER" --default-character-set=utf8mb4 jobhot "$@"; }
val() { app -N -e "$1" 2>&1; }
expect() { local got; got="$(val "$2")"; [[ "$got" == "$3" ]] && ok "$1" || bad "$1 (wanted '$3', got '$got')"; }
# a statement that must run without any error, as the API account
runs() { local out; out="$(app -e "$2" 2>&1)" && ok "$1" || bad "$1: $out"; }
# a statement the server must refuse for lack of a privilege or because a key forbids it
refused() { local out; out="$(app -e "$2" 2>&1)" && bad "$1 (it was allowed)" || { [[ "$out" == *"$3"* ]] && ok "$1" || bad "$1 (refused, but with: $out)"; }; }

# ---- the grants are the documented ones
[[ "$("${MDB[@]}" -N -e "SHOW GRANTS FOR '$APP_USER'@'%'" | sed -n '2,$p')" == "GRANT SELECT, INSERT, UPDATE, DELETE ON \`jobhot\`.* TO \`$APP_USER\`@\`%\`" ]] \
  && ok "the account holds exactly SELECT, INSERT, UPDATE, DELETE on jobhot" || bad "unexpected grants"

# ---- every table: readable, and a no-op write is accepted (so no table was created outside the grant's reach)
tables="$("${MDB[@]}" -N -e "SELECT table_name FROM information_schema.tables WHERE table_schema='jobhot' AND table_type='BASE TABLE'")"
all=1; n=0; for t in $tables; do n=$((n+1)); app -e "SELECT 1 FROM \`$t\` LIMIT 1; DELETE FROM \`$t\` WHERE 1 = 0" >/dev/null 2>&1 || { all=0; bad "table $t is not usable by the account"; }; done
[[ $all == 1 && $n -ge 12 ]] && ok "all $n tables accept SELECT and DELETE from the account"

# ---- registration: user + employer + avatar file in one go, then the owner back-fill (EfUserRepository.CreateAsync)
runs "registration inserts the file row, the user and the company row" "
  START TRANSACTION;
  INSERT INTO stored_files (kind, storage_key, original_name, content_type, size_bytes, sha256) VALUES ('avatar', REPEAT('a',32), 'avatar.png', 'image/png', 10, REPEAT('e',64));
  SET @f = LAST_INSERT_ID();
  INSERT INTO users (full_name, email, password, role, status, avatar_file_id, consent_version, consent_at) VALUES ('Nhà tuyển dụng 💼', 'emp@dep06.test', 'hash', 'employer', 'active', @f, '2026-12', UTC_TIMESTAMP());
  SET @e = LAST_INSERT_ID();
  INSERT INTO employers (user_id, name, industry) VALUES (@e, 'Công ty DEP-06', 'Công nghệ thông tin');
  COMMIT;
  UPDATE stored_files SET owner_user_id = @e WHERE id = @f;"
runs "a seeker registers without a file" "INSERT INTO users (full_name, email, password, role, status) VALUES ('Ứng viên DEP-06', 'seek@dep06.test', 'hash', 'user', 'active')"
refused "a second account with the same e-mail is refused by the unique key, not by a privilege" "INSERT INTO users (full_name, email, password, role, status) VALUES ('again', 'seek@dep06.test', 'hash', 'user', 'active')" "Duplicate entry"
expect "the Vietnamese name and the emoji came back intact" "SELECT full_name FROM users WHERE email='emp@dep06.test'" "Nhà tuyển dụng 💼"
expect "the owner back-fill reached the file row" "SELECT COUNT(*) FROM stored_files f JOIN users u ON u.id=f.owner_user_id WHERE u.email='emp@dep06.test'" "1"

# ---- profile files: two file rows and the links on the user (EfUserRepository.UpdateSeekerProfileAsync)
runs "a profile update with a CV and an avatar" "
  SET @s = (SELECT id FROM users WHERE email='seek@dep06.test');
  INSERT INTO stored_files (owner_user_id, kind, storage_key, original_name, content_type, size_bytes, sha256) VALUES (@s, 'avatar', REPEAT('b',32), 'avatar.png', 'image/png', 10, REPEAT('e',64));
  SET @a = LAST_INSERT_ID();
  INSERT INTO stored_files (owner_user_id, kind, storage_key, original_name, content_type, size_bytes, sha256) VALUES (@s, 'cv', REPEAT('c',32), 'Hồ sơ.pdf', 'application/pdf', 10, REPEAT('e',64));
  SET @c = LAST_INSERT_ID();
  UPDATE users SET full_name = 'Ứng viên DEP-06', avatar_file_id = @a, cv_file_id = @c WHERE id = @s;"
expect "the user points at both files" "SELECT COUNT(*) FROM users WHERE email='seek@dep06.test' AND avatar_file_id IS NOT NULL AND cv_file_id IS NOT NULL" "1"
refused "a file of an unknown kind is refused by the CHECK constraint" "INSERT INTO stored_files (kind, storage_key, original_name, content_type, size_bytes, sha256) VALUES ('video', REPEAT('d',32), 'v', 'video/mp4', 1, REPEAT('e',64))" "CONSTRAINT"

# ---- posting, approval, application (EfApplicationRepository.TryCreateAsync copies the user's current CV)
runs "an employer's posting is written as pending" "
  INSERT INTO jobs (company_id, title, company, location, work_type, level, status) VALUES ((SELECT id FROM employers WHERE name='Công ty DEP-06'), 'DEP-06 job', 'Công ty DEP-06', 'Hà Nội', 'Full-time', 'Junior', 'pending');"
runs "an administrator approves it" "UPDATE jobs SET status='active' WHERE title='DEP-06 job' AND status <> 'active'"
runs "the seeker applies and the CV link is copied" "
  INSERT INTO applications (user_id, job_id, status, cv_file_id)
  SELECT u.id, j.id, 'new', u.cv_file_id FROM users u JOIN jobs j ON j.title='DEP-06 job' WHERE u.email='seek@dep06.test'"
refused "applying twice is refused by the unique key" "INSERT INTO applications (user_id, job_id, status) SELECT u.id, j.id, 'new' FROM users u JOIN jobs j ON j.title='DEP-06 job' WHERE u.email='seek@dep06.test'" "Duplicate entry"
expect "the application kept the CV" "SELECT COUNT(*) FROM applications WHERE cv_file_id IS NOT NULL" "1"
runs "the employer moves the application along" "UPDATE applications SET status='interview' WHERE status='new'"

# ---- password reset (EfPasswordResetRepository)
runs "a reset is requested, guessed wrongly, verified and consumed" "
  UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE email='seek@dep06.test' AND used_at IS NULL;
  INSERT INTO password_resets (email, otp_hash, otp_expires_at, created_at) VALUES ('seek@dep06.test', 'otp', UTC_TIMESTAMP() + INTERVAL 10 MINUTE, UTC_TIMESTAMP());
  SET @r = LAST_INSERT_ID();
  UPDATE password_resets SET attempts = attempts + 1 WHERE id = @r;
  UPDATE password_resets SET verified_at = UTC_TIMESTAMP(), reset_token_hash = 'tok', reset_expires_at = UTC_TIMESTAMP() + INTERVAL 10 MINUTE WHERE id = @r AND used_at IS NULL AND verified_at IS NULL;
  UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE id = @r AND used_at IS NULL;
  UPDATE users SET password = 'new-hash', password_changed_at = UTC_TIMESTAMP() WHERE email='seek@dep06.test' AND deleted_at IS NULL;"
expect "the reset is single use" "SELECT COUNT(*) FROM password_resets WHERE email='seek@dep06.test' AND used_at IS NOT NULL AND attempts = 1" "1"

# ---- admin changes (EfAdminRepository, EfAuditLog)
runs "an administrator edits a user, a job and a category and the audit row is written" "
  UPDATE users SET full_name='DEP-06 renamed', status='suspended' WHERE email='seek@dep06.test' AND role <> 'admin';
  UPDATE jobs SET title='DEP-06 job', location='Đà Nẵng', salary=NULL WHERE title='DEP-06 job';
  INSERT INTO categories (name, icon) VALUES ('DEP-06 category', 'flask-conical');
  UPDATE categories SET name='DEP-06 category b' WHERE name='DEP-06 category';
  INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, target_label, created_at) VALUES (1, 'dep06.check', 'job', 1, 'DEP-06 job', UTC_TIMESTAMP());"
runs "a category in use by a job can be deleted (the job keeps existing)" "
  UPDATE jobs SET category_id = (SELECT id FROM categories WHERE name='DEP-06 category b') WHERE title='DEP-06 job';
  DELETE FROM categories WHERE name='DEP-06 category b';"
expect "the job lost only its category" "SELECT COUNT(*) FROM jobs WHERE title='DEP-06 job' AND category_id IS NULL" "1"
runs "an employer account is closed down: postings closed, then the account soft-deleted" "
  UPDATE jobs SET status='closed' WHERE company_id = (SELECT id FROM employers WHERE name='Công ty DEP-06');
  UPDATE users SET deleted_at = UTC_TIMESTAMP(), status='suspended' WHERE email='emp@dep06.test' AND role <> 'admin';"
runs "an administrator deletes the posting: its applications go with it by cascade" "DELETE FROM jobs WHERE title='DEP-06 job'"
expect "the cascade removed the application (no extra privilege needed)" "SELECT COUNT(*) FROM applications" "0"
runs "the account hard-deletes the test users: the company row cascades and the file links are cleared" "DELETE FROM users WHERE email LIKE '%@dep06.test'"
expect "the company row went with its user" "SELECT COUNT(*) FROM employers" "0"
expect "file rows are kept for the purge job (owner set to NULL)" "SELECT COUNT(*) FROM stored_files WHERE owner_user_id IS NOT NULL" "0"
runs "the account clears what is left" "DELETE FROM stored_files; DELETE FROM password_resets; DELETE FROM admin_audit_log WHERE action='dep06.check'"

# ---- nothing beyond DML
n=0; for stmt in "CREATE TABLE zz_dep06 (a INT)" "CREATE TEMPORARY TABLE zz_dep06 (a INT)" "ALTER TABLE users ADD COLUMN zz_dep06 INT" "DROP TABLE categories" "TRUNCATE TABLE categories" \
  "CREATE INDEX zz_dep06 ON categories (name)" "CREATE VIEW zz_dep06 AS SELECT 1" "CREATE TRIGGER zz_dep06 BEFORE INSERT ON categories FOR EACH ROW SET NEW.name = NEW.name" \
  "LOCK TABLES categories WRITE" "CREATE USER zz_dep06@'%'" "GRANT SELECT ON jobhot.* TO zz_dep06@'%'" "SELECT user FROM mysql.user LIMIT 1" "SELECT 1 INTO OUTFILE '/tmp/zz_dep06_out'" "SET GLOBAL max_connections = 5" "DROP DATABASE jobhot"; do
  app -e "$stmt" >/dev/null 2>&1 && { bad "the account was allowed: $stmt"; n=1; }; done
[[ $n == 0 ]] && ok "schema changes, temporary tables, table locks, accounts, grants, system tables, file writes and server settings are all refused"
expect "the schema is untouched" "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='jobhot' AND table_name IN ('users','categories')" "2"

# ---- what the EF/Pomelo connection does on its own needs no privilege either
runs "the connection set-up and health check statements work" "SELECT 1; SET NAMES utf8mb4; SHOW VARIABLES LIKE 'sql_mode'; SELECT @@version; SELECT @@session.time_zone"
echo "$PASS passed, $FAIL failed"
if [[ $FAIL == 0 ]]; then
  echo "To run the real repositories as this account (needs the .NET SDK; the database is dropped when this script runs again):"
  echo "  export API_ACCOUNT_PASSWORD=<a password you choose>, run this script again, then in the same shell:"
  # \$ is printed as typed: the hint works without the variable, and never shows a password that was set.
  echo "  JOBHOT_TEST_API_DB=\"Server=127.0.0.1;Database=jobhot;User ID=$APP_USER;Password=\$API_ACCOUNT_PASSWORD\" dotnet test backend/JobHot.slnx -c Release --filter FullyQualifiedName~ApiAccountFlowsTests"
fi
[[ $FAIL == 0 ]]
