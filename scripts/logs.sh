#!/usr/bin/env bash
# `make logs` (DEP-09). With the compose stack (DEP-03, deploy/docker-compose.yml) it follows the containers' logs; without Docker it follows the local dev logs.
# Usage: bash scripts/logs.sh [service]
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -f deploy/docker-compose.yml ]] && command -v docker >/dev/null 2>&1; then
  exec docker compose -f deploy/docker-compose.yml logs -f --tail=200 "$@"
fi

found=()
for f in /tmp/jobhot-php.log /tmp/jobhot-harness.log; do [[ -f "$f" ]] && found+=("$f"); done
if [[ ${#found[@]} -eq 0 ]]; then
  echo "No logs yet. 'make dev' writes the PHP API log to /tmp/jobhot-php.log; the .NET API (dotnet run) logs to its own terminal." >&2
  echo "Server logs (docker compose logs) need Docker; for a deployed stack use 'make logs ENV=staging|prod'. Log shipping is DEP-10." >&2
  exit 0
fi
echo ">> following: ${found[*]}   (Ctrl-C stops)" >&2
exec tail -n 100 -F "${found[@]}"
