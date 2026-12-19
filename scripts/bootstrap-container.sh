#!/usr/bin/env bash
# Install and start the local toolchain (php-cli + MariaDB) inside a bare Debian/Ubuntu container/VM that has no systemd.
# Idempotent: safe to re-run. LOCAL DEV / SCRATCH SANDBOXES ONLY — this starts an unauthenticated root DB (socket) on localhost.
# Usage: bash scripts/bootstrap-container.sh          (must run as root; needs apt access)
set -euo pipefail
[[ "$(id -u)" == "0" ]] || { echo "run as root" >&2; exit 1; }
command -v apt-get >/dev/null || { echo "Debian/Ubuntu only (apt-get not found)" >&2; exit 1; }

if ! command -v php >/dev/null || ! command -v mariadb >/dev/null; then
  echo ">> installing php-cli, php-mysql, php-mbstring, php-curl, mariadb-server"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq php-cli php-mysql php-mbstring php-curl mariadb-server >/dev/null
fi

if ! mariadb -uroot -e "select 1" >/dev/null 2>&1; then
  echo ">> starting MariaDB (no systemd: mysqld_safe in the background)"
  mkdir -p /run/mysqld && chown mysql:mysql /run/mysqld
  setsid nohup mysqld_safe --user=mysql >/tmp/mariadb.log 2>&1 &
  for _ in $(seq 1 40); do mariadb -uroot -e "select 1" >/dev/null 2>&1 && break; sleep 1; done
fi
mariadb -uroot -e "select 1" >/dev/null 2>&1 || { echo "MariaDB did not start; see /tmp/mariadb.log" >&2; exit 1; }
echo ">> ready: $(php -v | head -n1) | $(mariadb -uroot -N -e 'select version()')"
echo ">> next: bash scripts/reset-db.sh   then   php -S 127.0.0.1:8081 -t server   (or: bash scripts/dev-up.sh)"
