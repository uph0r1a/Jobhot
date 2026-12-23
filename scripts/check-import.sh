#!/usr/bin/env bash
# MIG-04: runs the legacy import (backend/import/legacy_import.py) on a LOCAL scratch MariaDB against the demo seed plus a fixture of awkward rows, and checks what landed.
# Drops only `jobhot_import_check*` databases. Skips (exit 0, says so) when there is no local MariaDB; REQUIRE_MARIADB=1 turns that into a failure (CI).
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a CLI <<<"${IMPORT_CHECK_CLI:-mariadb -uroot}" # the test reads the same variable
if ! "${CLI[@]}" -e "select 1" >/dev/null 2>&1; then
  echo "check-import: no local MariaDB (bash scripts/bootstrap-container.sh); skipped" >&2
  [[ "${REQUIRE_MARIADB:-}" == "1" ]] && exit 1
  exit 0
fi
python3 backend/import/test_legacy_import.py
