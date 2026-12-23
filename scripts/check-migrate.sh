#!/usr/bin/env bash
# DEP-03/DEP-06: runs deploy/migrate/migrate.sh against a throw-away database on the LOCAL MariaDB (root over the unix socket): an empty database gets the
# schema and every patch, a second run changes nothing, no demo accounts exist, and a broken patch stops the run with a non-zero exit. It also proves the
# API's database account (DEP-06): exactly SELECT/INSERT/UPDATE/DELETE on jobhot, an over-privileged account is narrowed, the env password is applied.
# Usage: bash scripts/check-migrate.sh      (skips when no local MariaDB answers; drops and re-creates the database `jobhot`: LOCAL SCRATCH ONLY)
set -uo pipefail
cd "$(dirname "$0")/.."
MDB=(mariadb -uroot --default-character-set=utf8mb4)
"${MDB[@]}" -e "select 1" >/dev/null 2>&1 || { echo "skip: no local MariaDB as root"; exit 0; }
APP_USER=jobhot_app_check; APP_PW='p@ss'"'"'w"rd$x\y'   # a password full of quote, backslash and dollar characters on purpose
SOCK="${MARIADB_SOCKET:-/run/mysqld/mysqld.sock}"
W="$(mktemp -d)"; trap 'rm -rf "$W"; "${MDB[@]}" -e "DROP USER IF EXISTS '"'$APP_USER'@'%'"'" >/dev/null 2>&1' EXIT; PASS=0; FAIL=0
ok() { PASS=$((PASS+1)); echo "ok   $1"; }; bad() { FAIL=$((FAIL+1)); echo "FAIL $1"; }
mkdir -p "$W/m/patches"; cp deploy/migrate/schema.sql "$W/m/"; cp backend/db/*.sql "$W/m/patches/"
export MARIADB_USER="$APP_USER" MARIADB_PASSWORD="$APP_PW"
export MARIADB_ROOT_PASSWORD=unused MIGRATE_DIR="$W/m" DB_HOST=localhost MIGRATE_CLIENT_ARGS="-S ${MARIADB_SOCKET:-/run/mysqld/mysqld.sock}"
# root over the socket needs no password; MYSQL_PWD is ignored then
snap() { "${MDB[@]}" -N -e "SELECT table_name, column_name, column_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='jobhot' ORDER BY 1, ordinal_position" | md5sum; }
"${MDB[@]}" -e "DROP DATABASE IF EXISTS jobhot"
out="$(bash deploy/migrate/migrate.sh 2>&1)"; st=$?
[[ $st == 0 ]] && ok "an empty database is migrated" || { bad "first run failed: $out"; }
[[ "$out" == *"loading the production schema"* ]] && ok "it loaded the schema" || bad "did not say it loaded the schema"
a="$(snap)"; users="$("${MDB[@]}" -N -e "SELECT COUNT(*) FROM jobhot.users")"; cats="$("${MDB[@]}" -N -e "SELECT COUNT(*) FROM jobhot.categories")"
[[ "$users" == 0 ]] && ok "production starts with no accounts" || bad "users=$users"
[[ "$cats" -gt 0 ]] && ok "the reference categories are there ($cats)" || bad "no categories"
icons="$("${MDB[@]}" -N -e "SELECT COUNT(*) FROM jobhot.categories WHERE icon IS NULL OR icon NOT REGEXP '^[a-z][a-z0-9-]*\$'")"
[[ "$icons" == 0 ]] && ok "every category icon is a key, not an emoji (patch 008, UI-04)" || bad "$icons category icons are not keys"
out="$(bash deploy/migrate/migrate.sh 2>&1)"; st=$?
[[ $st == 0 && "$out" == *"patches only"* ]] && ok "a second run succeeds and only applies patches" || bad "second run: $out"
[[ "$(snap)" == "$a" ]] && ok "the second run changes no column" || bad "the second run changed the schema"
"${MDB[@]}" -e "INSERT INTO jobhot.categories (name) VALUES ('keep-me')" 2>/dev/null; bash deploy/migrate/migrate.sh >/dev/null 2>&1
[[ "$("${MDB[@]}" -N -e "SELECT COUNT(*) FROM jobhot.categories WHERE name='keep-me'")" == 1 ]] && ok "existing rows survive a re-run" || bad "a row was lost"
# --- the API's database account (DEP-06) ---
as_app() { local pw="$1"; shift; MYSQL_PWD="$pw" mariadb -S "$SOCK" -u"$APP_USER" --default-character-set=utf8mb4 jobhot "$@"; }
grants() { "${MDB[@]}" -N -e "SHOW GRANTS FOR '$APP_USER'@'%'" | sed -n '2,$p'; }
want="GRANT SELECT, INSERT, UPDATE, DELETE ON \`jobhot\`.* TO \`$APP_USER\`@\`%\`"
[[ "$(grants)" == "$want" ]] && ok "the API's account has exactly SELECT, INSERT, UPDATE, DELETE on jobhot" || bad "grants are: $(grants)"
as_app "$APP_PW" -e "INSERT INTO categories (name) VALUES ('app-row'); UPDATE categories SET name='app-row2' WHERE name='app-row'; SELECT COUNT(*) FROM categories WHERE name='app-row2'; DELETE FROM categories WHERE name='app-row2'" >/dev/null 2>&1 \
  && ok "it can read and write rows (a password with quotes, a backslash and a dollar sign works)" || bad "the account cannot read or write rows"
denied=0; for stmt in "CREATE TABLE zz_probe (a INT)" "ALTER TABLE users ADD COLUMN zz_probe INT" "DROP TABLE categories" "TRUNCATE TABLE categories" "CREATE INDEX zz_probe ON categories (name)" "CREATE TRIGGER zz_probe BEFORE INSERT ON categories FOR EACH ROW SET NEW.name = NEW.name"; do
  as_app "$APP_PW" -e "$stmt" >/dev/null 2>&1 && { bad "the account was allowed: $stmt"; denied=1; }; done
[[ $denied == 0 ]] && ok "it cannot change the schema (create, alter, drop, truncate, index, trigger are refused)"
[[ "$("${MDB[@]}" -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='jobhot' AND table_name IN ('categories','users')")" == 2 ]] || bad "a table went missing"
denied=0; for stmt in "CREATE USER zz_probe@'%'" "GRANT SELECT ON jobhot.* TO zz_probe@'%'" "SELECT user FROM mysql.user LIMIT 1" "SELECT 1 INTO OUTFILE '/tmp/zz_probe_out'" "FLUSH PRIVILEGES" "SET GLOBAL max_connections = 5"; do
  as_app "$APP_PW" -e "$stmt" >/dev/null 2>&1 && { bad "the account was allowed: $stmt"; denied=1; }; done
[[ $denied == 0 ]] && ok "it cannot create accounts, grant, read the system schema, write files or change server settings"
[[ "$(as_app "$APP_PW" -N -e "SHOW DATABASES" | sort | tr '\n' ' ')" == "information_schema jobhot " ]] && ok "it sees no database but its own" || bad "it sees: $(as_app "$APP_PW" -N -e "SHOW DATABASES" | tr '\n' ' ')"
# an account the database image (or an older deploy) left with all rights is narrowed by the next run
"${MDB[@]}" -e "GRANT ALL PRIVILEGES ON *.* TO '$APP_USER'@'%' WITH GRANT OPTION; GRANT ALL PRIVILEGES ON jobhot.* TO '$APP_USER'@'%'; GRANT SELECT ON mysql.user TO '$APP_USER'@'%'"
as_app "$APP_PW" -e "CREATE TABLE zz_probe (a INT); DROP TABLE zz_probe" >/dev/null 2>&1 && ok "(setup) the account really had all rights" || bad "setup: the over-privileged account could not create a table"
bash deploy/migrate/migrate.sh >/dev/null 2>&1; [[ "$(grants)" == "$want" ]] && ok "an over-privileged account is narrowed by the next run" || bad "still: $(grants)"
as_app "$APP_PW" -e "CREATE TABLE zz_probe (a INT)" >/dev/null 2>&1 && bad "the narrowed account can still create tables" || ok "the narrowed account can no longer create tables"
# the password in the env file wins: a rotation is applied by the next deploy
new_pw='n3w"pw'"'"'\'; MARIADB_PASSWORD="$new_pw" bash deploy/migrate/migrate.sh >/dev/null 2>&1
as_app "$new_pw" -e "select 1" >/dev/null 2>&1 && ! as_app "$APP_PW" -e "select 1" >/dev/null 2>&1 && ok "a changed MARIADB_PASSWORD is applied and the old one stops working" || bad "the password was not rotated"
MARIADB_PASSWORD="$APP_PW" bash deploy/migrate/migrate.sh >/dev/null 2>&1
out="$(MARIADB_USER=root bash deploy/migrate/migrate.sh 2>&1)"; [[ $? != 0 && "$out" == *"must not be root"* ]] && ok "root is refused as the API's account" || bad "root accepted: $out"
out="$(MARIADB_PASSWORD='' bash deploy/migrate/migrate.sh 2>&1)"; [[ $? != 0 && "$out" == *"MARIADB_PASSWORD"* ]] && ok "a missing application password is named" || bad "empty app password: $out"
echo "SELECT * FROM no_such_table_x;" > "$W/m/patches/999_broken.sql"
out="$(bash deploy/migrate/migrate.sh 2>&1)"; st=$?
[[ $st != 0 ]] && ok "a broken patch stops the run with a non-zero exit" || bad "a broken patch passed"
MARIADB_DATABASE=other out="$(MARIADB_DATABASE=other bash deploy/migrate/migrate.sh 2>&1)"; [[ $? != 0 ]] && ok "another database name is refused" || bad "other name accepted"
unset MARIADB_ROOT_PASSWORD; out="$(bash deploy/migrate/migrate.sh 2>&1)"; [[ $? != 0 && "$out" == *"MARIADB_ROOT_PASSWORD"* ]] && ok "a missing root password is named" || bad "missing password not caught"
echo "$PASS passed, $FAIL failed"; [[ $FAIL == 0 ]]
