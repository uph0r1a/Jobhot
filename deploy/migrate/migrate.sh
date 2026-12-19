#!/usr/bin/env bash
# The one-shot `migrate` service of deploy/docker-compose.yml (DEP-03, DEP-06): runs before the API on every deploy and exits.
#   1. an empty database gets the production schema (deploy/migrate/schema.sql = `node scripts/production-schema.mjs`: tables and the reference categories, NO demo
#      rows; scripts/compose-files.test.mjs fails when the file drifts from the generator);
#   2. every forward-only patch in backend/db/*.sql is applied in file-name order. They are all safe to run twice (tested on a real MariaDB: scripts/check-migrate.sh);
#   3. the API's own database account (MARIADB_USER, MARIADB_PASSWORD) is created if missing, gets the password from the env file, and is left with exactly
#      SELECT, INSERT, UPDATE, DELETE on jobhot.* and nothing else (DEP-06): everything it was given before is revoked first, so an account the database image created
#      with all rights, or one left over from an older deploy, is narrowed too. The result is read back from information_schema and the deploy stops if it differs.
#      Why DML is enough: the API never changes the schema. Every statement comes from EF Core queries (no raw SQL, no EnsureCreated/Migrate: scripts/db-privileges.test.mjs
#      fails when one appears); the schema belongs to the patches above, which run as root here.
# Nothing is ever dropped or undone here: a patch that fails stops the deploy before the new API starts (`up --wait` fails, ops.sh puts the previous tag back).
# Needs: MARIADB_ROOT_PASSWORD (the image's root account; the API itself never uses it), MARIADB_USER and MARIADB_PASSWORD (the API's account, never root).
# Optional: DB_HOST (db), MIGRATE_DIR (/migrate), MIGRATE_CLIENT_ARGS.
set -euo pipefail
: "${MARIADB_ROOT_PASSWORD:?MARIADB_ROOT_PASSWORD is not set}"
: "${MARIADB_USER:?MARIADB_USER is not set (the database account of the API)}"
: "${MARIADB_PASSWORD:?MARIADB_PASSWORD is not set (the database password of the API)}"
[[ "$MARIADB_USER" != "root" ]] || { echo "migrate: MARIADB_USER must not be root: the API never gets the root account" >&2; exit 1; }
DIR="${MIGRATE_DIR:-/migrate}"
DB="${MARIADB_DATABASE:-jobhot}"
[[ "$DB" == "jobhot" ]] || { echo "migrate: the schema and the patches are written for a database named jobhot, not '$DB'" >&2; exit 1; }
export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"
# shellcheck disable=SC2206
CLIENT=(mariadb -h "${DB_HOST:-db}" -uroot --default-character-set=utf8mb4 ${MIGRATE_CLIENT_ARGS:-})

has_users="$("${CLIENT[@]}" -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$DB' AND table_name = 'users'")"
if [[ "$has_users" == "0" ]]; then
  echo "migrate: empty database, loading the production schema"
  "${CLIENT[@]}" < "$DIR/schema.sql"
else
  echo "migrate: schema present, applying patches only"
fi

shopt -s nullglob
patches=("$DIR"/patches/*.sql)
[[ ${#patches[@]} -gt 0 ]] || { echo "migrate: no patches found in $DIR/patches" >&2; exit 1; }
for patch in "${patches[@]}"; do
  echo "migrate: $(basename "$patch")"
  "${CLIENT[@]}" "$DB" < "$patch"
done

# 3. The API's account. Values travel base64-encoded and are quoted by the server (QUOTE), so no character in a name or password can break the statements.
b64() { printf '%s' "$1" | base64 -w0; }
WHO="SET @u = CONVERT(FROM_BASE64('$(b64 "$MARIADB_USER")') USING utf8mb4), @p = CONVERT(FROM_BASE64('$(b64 "$MARIADB_PASSWORD")') USING utf8mb4); SET @acct = CONCAT(QUOTE(@u), '@''%''');"
echo "migrate: the API's database account: SELECT, INSERT, UPDATE, DELETE on $DB, nothing else"
"${CLIENT[@]}" <<SQL
$WHO
SET @s = CONCAT('CREATE USER IF NOT EXISTS ', @acct, ' IDENTIFIED BY ', QUOTE(@p)); PREPARE st FROM @s; EXECUTE st;
SET @s = CONCAT('ALTER USER ', @acct, ' IDENTIFIED BY ', QUOTE(@p)); PREPARE st FROM @s; EXECUTE st;
SET @s = CONCAT('REVOKE ALL PRIVILEGES, GRANT OPTION FROM ', @acct); PREPARE st FROM @s; EXECUTE st;
SET @s = CONCAT('GRANT SELECT, INSERT, UPDATE, DELETE ON $DB.* TO ', @acct); PREPARE st FROM @s; EXECUTE st;
DEALLOCATE PREPARE st;
SQL
# Read it back: schema rights are exactly these four, and no global, other-schema, table or column rights exist.
granted="$("${CLIENT[@]}" -N <<SQL
$WHO
SELECT
  (SELECT IFNULL(GROUP_CONCAT(privilege_type ORDER BY privilege_type), '') FROM information_schema.SCHEMA_PRIVILEGES WHERE CONVERT(grantee USING utf8mb4) = @acct AND table_schema = '$DB'),
  (SELECT COUNT(*) FROM information_schema.SCHEMA_PRIVILEGES WHERE CONVERT(grantee USING utf8mb4) = @acct AND table_schema <> '$DB'),
  (SELECT COUNT(*) FROM information_schema.USER_PRIVILEGES WHERE CONVERT(grantee USING utf8mb4) = @acct AND privilege_type <> 'USAGE'),
  (SELECT COUNT(*) FROM information_schema.TABLE_PRIVILEGES WHERE CONVERT(grantee USING utf8mb4) = @acct),
  (SELECT COUNT(*) FROM information_schema.COLUMN_PRIVILEGES WHERE CONVERT(grantee USING utf8mb4) = @acct);
SQL
)"
if [[ "$granted" != $'DELETE,INSERT,SELECT,UPDATE\t0\t0\t0\t0' ]]; then
  echo "migrate: the API's account does not have exactly SELECT, INSERT, UPDATE, DELETE on $DB (read back: '$granted'); stopping the deploy" >&2
  exit 1
fi

echo "migrate: done ($(( ${#patches[@]} )) patches, users=$("${CLIENT[@]}" -N -e "SELECT COUNT(*) FROM $DB.users"))"
