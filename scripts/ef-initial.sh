#!/usr/bin/env bash
# PRAC-22: the steps that need NuGet. Creates the first EF migration, builds an empty database from it, compares that with what the seed and
# backend/db build, and only when the two are the same writes the SQL that marks existing databases as migrated.
# LOCAL SCRATCH MariaDB only (root over the socket): it drops and recreates `jobhot` and `jobhot_ef`.
# Usage: bash scripts/ef-initial.sh
set -euo pipefail
cd "$(dirname "$0")/.."
command -v dotnet >/dev/null || { echo "the .NET SDK is needed" >&2; exit 1; }

tools="$(mktemp -d)"
script="$tools/initial.sql"
trap 'rm -rf "$tools"' EXIT
dotnet tool install dotnet-ef --version 9.0.0 --tool-path "$tools"
ef() { "$tools/dotnet-ef" "$@" --project backend/src/JobHot.Infrastructure --startup-project backend/src/JobHot.Api; }

migrations=backend/src/JobHot.Infrastructure/Persistence/Migrations
ls "$migrations"/*_Initial.cs >/dev/null 2>&1 || ef migrations add Initial --output-dir Persistence/Migrations
ef migrations script --output "$script"

bash scripts/reset-db.sh
mariadb -uroot -e "drop database if exists jobhot_ef; create database jobhot_ef character set utf8mb4 collate utf8mb4_unicode_ci"
mariadb -uroot --default-character-set=utf8mb4 jobhot_ef < "$script"
if ! python3 scripts/schema-diff.py jobhot jobhot_ef; then
  cp "$script" ef-initial-script.sql
  echo "The migration does not yet match backend/db. Nothing was marked. The script is in ef-initial-script.sql: fix the model (or send the output above), delete $migrations and run again." >&2
  exit 1
fi

id="$(basename "$(ls "$migrations"/*_Initial.cs | head -n 1)" .cs)"
cat > backend/db/maintenance/ef-baseline.sql <<SQL
-- PRAC-22: run ONCE on each existing database (every backend/db patch applied) so that EF does not create the tables again.
CREATE TABLE IF NOT EXISTS \`__EFMigrationsHistory\` (
  \`MigrationId\` varchar(150) NOT NULL,
  \`ProductVersion\` varchar(32) NOT NULL,
  PRIMARY KEY (\`MigrationId\`)
) CHARACTER SET=utf8mb4;
INSERT IGNORE INTO \`__EFMigrationsHistory\` (\`MigrationId\`, \`ProductVersion\`) VALUES ('$id', '9.0.0');
SQL
echo "OK: $id matches backend/db. Commit $migrations and backend/db/maintenance/ef-baseline.sql."
