#!/usr/bin/env bash
# The server-side monitor (DEP-10). Runs every 5 minutes from a systemd timer (deploy/systemd/jobhot-monitor.{service,timer}), looks at the site, the containers, the disk,
# the CPU, the memory, the database, the TLS certificate and the backups, counts the errors the API and the proxy logged since the last run, and tells YOU by the command
# you configure when something starts to be wrong, again every REPEAT_MIN minutes while it stays wrong, and once more when it is fine again. Install: docs/monitoring.md.
#
#   bash deploy/monitor.sh            one run (what the timer does); prints one line per finding; exit 1 while any problem is active, 0 when all is well
#   bash deploy/monitor.sh --test     send a test message through ALERT_CMD and exit (do this once after installing: an alert path nobody tested is not an alert path)
#
# Settings: the file MONITOR_ENV_FILE (default /etc/jobhot/monitor.env, mode 600 because ALERT_CMD usually holds a token), or the environment. Defaults in braces.
#   ENV_NAME {prod}          the compose project is jobhot-<ENV_NAME>
#   MONITOR_URL              the public address, e.g. https://jobhot.example (default: https://<SITE_ADDRESS> from deploy/<ENV_NAME>.env when that is a domain name)
#   ALERT_CMD                a command that takes the message as its LAST argument, e.g. "/opt/jobhot/scripts/alert-ntfy.sh" (docs/monitoring.md has ready-made ones for ntfy,
#                            Telegram and e-mail). Empty: findings only go to the journal, nobody is told
#   PING_URL                 a dead-man's-switch URL (healthchecks.io style): pinged every run, /fail appended while a problem is active. If THIS machine or this timer
#                            stops, the service notices the missing ping: the one failure the monitor cannot report itself
#   DISK_WARN {80} DISK_CRIT {90}   percent used of / and of Docker's data directory
#   LOAD_FACTOR {2}          the 5-minute load average divided by the number of cores; at or above this is "overloaded"
#   MEM_MIN_PCT {10}         alert when less than this percent of memory is available
#   DB_CONN_PCT {80}         alert when this percent of max_connections is in use
#   ERR_MAX {5}              alert when this many error lines (API) or 5xx responses (proxy) appeared since the last run
#   CERT_DAYS {14}           alert when the certificate expires within this many days (Caddy renews at 30: this firing means renewal is broken)
#   BACKUP_DIR, BACKUP_MAX_AGE_H {36}   alert when the newest file in BACKUP_DIR is older than that (optional; the backup job has its own alert too)
#   MAINT_MAX_H {4}          alert when maintenance mode has been left on that long
#   REPEAT_MIN {360}         how often a problem that stays is announced again
#   STATE_DIR {/opt/jobhot/deploy/.state}
# Never sent: passwords, cookies, request bodies, query strings, stack traces or the State of a log line. An error line is reduced to its category and message text.
# Tested by scripts/test-monitor.sh against stand-ins for docker, df, curl and openssl. NOT run on a real server yet: TEST.md (DEP-10).
set -uo pipefail

MONITOR_ENV_FILE="${MONITOR_ENV_FILE:-/etc/jobhot/monitor.env}"
if [[ -f "$MONITOR_ENV_FILE" ]]; then
  perm="$(stat -c '%a' "$MONITOR_ENV_FILE" 2>/dev/null || stat -f '%Lp' "$MONITOR_ENV_FILE")"
  [[ "${perm: -2}" == "00" ]] || { echo "monitor: $MONITOR_ENV_FILE is readable by group or other (mode $perm): chmod 600 $MONITOR_ENV_FILE" >&2; exit 2; }
  set -a; # shellcheck disable=SC1090
  source "$MONITOR_ENV_FILE"; set +a
fi

ENV_NAME="${ENV_NAME:-prod}"
PROJECT="jobhot-${ENV_NAME}"
STATE_DIR="${STATE_DIR:-/opt/jobhot/deploy/.state}"
PROC_DIR="${PROC_DIR:-/proc}"
DISK_WARN="${DISK_WARN:-80}"; DISK_CRIT="${DISK_CRIT:-90}"; LOAD_FACTOR="${LOAD_FACTOR:-2}"; MEM_MIN_PCT="${MEM_MIN_PCT:-10}"
DB_CONN_PCT="${DB_CONN_PCT:-80}"; ERR_MAX="${ERR_MAX:-5}"; CERT_DAYS="${CERT_DAYS:-14}"; BACKUP_MAX_AGE_H="${BACKUP_MAX_AGE_H:-36}"
MAINT_MAX_H="${MAINT_MAX_H:-4}"; REPEAT_MIN="${REPEAT_MIN:-360}"; FIRST_WINDOW_MIN="${FIRST_WINDOW_MIN:-6}"
STATE_FILE="$STATE_DIR/monitor-${ENV_NAME}.state"
MAINT_FLAG="$STATE_DIR/maintenance-${ENV_NAME}/on"
NOW="$(date +%s)"
HOST="$(hostname 2>/dev/null || echo server)"

clean() { printf '%s' "$1" | tr -d '\000-\010\013\014\016-\037' | tr '\n\t' '  ' | cut -c1-"${2:-300}"; }

send_alert() { # send_alert <message>
  [[ -n "${ALERT_CMD:-}" ]] || { echo "monitor: ALERT_CMD is not set: the message below was only written to the log" >&2; return 1; }
  local -a cmd; read -r -a cmd <<<"$ALERT_CMD"
  "${cmd[@]}" "$1" || { echo "monitor: the alert command failed" >&2; return 1; }
}

if [[ "${1:-}" == "--test" ]]; then
  send_alert "[jobhot $ENV_NAME @ $HOST] test message from deploy/monitor.sh: if you can read this, alerts reach you." && { echo "test message sent"; exit 0; }
  exit 1
fi

# ---------------------------------------------------------------- findings
declare -A ACTIVE=()      # key -> message, every problem found in THIS run
problem() { ACTIVE["$1"]="$(clean "$2")"; echo "PROBLEM  $1: ${ACTIVE[$1]}"; }
okay()    { echo "ok       $1${2:+: $2}"; }
has()     { command -v "$1" >/dev/null 2>&1; }

declare -A S_FIRST=() S_LAST=() S_MSG=()
if [[ -f "$STATE_FILE" ]]; then
  while IFS=$'\t' read -r k first last msg; do [[ -n "$k" ]] && { S_FIRST[$k]="$first"; S_LAST[$k]="$last"; S_MSG[$k]="$msg"; }; done <"$STATE_FILE"
fi
LAST_RUN="${S_LAST[__run]:-0}"
SINCE_MIN="$FIRST_WINDOW_MIN"
if [[ "$LAST_RUN" -gt 0 ]]; then SINCE_MIN=$(( (NOW - LAST_RUN + 59) / 60 )); [[ $SINCE_MIN -ge 1 ]] || SINCE_MIN=1; fi
SINCE="${SINCE_MIN}m"

MAINT=0; [[ -e "$MAINT_FLAG" ]] && MAINT=1

container_of() { docker ps -a --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=$1" --format '{{.Names}}' 2>/dev/null | head -1; }

# ---- 1. the site, from this machine's side (the external uptime check is the view from outside: docs/monitoring.md)
base="${MONITOR_URL:-}"
if [[ -z "$base" && -f "/opt/jobhot/deploy/${ENV_NAME}.env" ]]; then
  addr="$(awk -F= '$1 == "SITE_ADDRESS" {gsub(/^["'"'"']|["'"'"']$/, "", $2); print $2}' "/opt/jobhot/deploy/${ENV_NAME}.env")"
  [[ "$addr" =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]] && base="https://$addr"
fi
base="${base%/}"
if [[ $MAINT == 1 ]]; then
  okay "site" "maintenance mode is ON: the public checks are skipped"
  age_h=$(( (NOW - $(stat -c %Y "$MAINT_FLAG" 2>/dev/null || echo "$NOW")) / 3600 ))
  [[ $age_h -lt $MAINT_MAX_H ]] || problem "maintenance_left_on" "maintenance mode has been on for ${age_h} hours: the site is serving the 503 page (make maintenance ENV=$ENV_NAME MODE=off)"
elif [[ -z "$base" ]]; then
  okay "site" "MONITOR_URL is not set and SITE_ADDRESS is not a domain: the public checks are skipped"
elif ! has curl; then
  problem "tooling" "curl is not installed: the site cannot be checked"
else
  for pair in "site_ready:/healthz:the API or the database is not answering" "site_front:/:the front page is not served"; do
    key="${pair%%:*}"; rest="${pair#*:}"; path="${rest%%:*}"; what="${rest#*:}"
    if code="$(curl -sS -o /dev/null -m 10 --retry 2 --retry-delay 5 --retry-all-errors -w '%{http_code}' "${base}${path}" 2>/dev/null)" && [[ "$code" == 200 ]]; then okay "$key" "${base}${path} answers 200"
    else problem "$key" "${base}${path} answered '${code:-no answer}': $what"; fi
  done
fi

# ---- 2. containers: every service up and healthy (migrate is a one-shot and must have exited with 0)
if has docker; then
  listing="$(docker ps -a --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Label "com.docker.compose.service"}}|{{.State}}|{{.Status}}' 2>/dev/null)"
  if [[ -z "$listing" ]]; then problem "containers" "no container of the project $PROJECT exists (is the stack deployed? is ENV_NAME right?)"
  else
    bad=""
    while IFS='|' read -r svc state status; do
      [[ -z "$svc" ]] && continue
      if [[ "$svc" == migrate ]]; then [[ "$state" == exited && "$status" == *"(0)"* ]] || bad="$bad $svc($status)"; continue; fi
      [[ "$state" == running && "$status" != *unhealthy* && "$status" != *"health: starting"* ]] || bad="$bad $svc($status)"
    done <<<"$listing"
    [[ -z "$bad" ]] && okay "containers" "all services are up and healthy" || problem "containers" "not running or not healthy:$bad (make logs ENV=$ENV_NAME SERVICE=<name>)"
  fi
else
  problem "tooling" "docker is not available to the monitor user: containers, database and logs cannot be checked"
fi

# ---- 3. disk
droot="$( { has docker && docker info --format '{{.DockerRootDir}}' 2>/dev/null; } || true)"; droot="${droot:-/var/lib/docker}"
worst=0; where=""
for dir in / "$droot"; do
  [[ -d "$dir" ]] || continue
  pct="$(df -P "$dir" 2>/dev/null | awk 'NR == 2 {gsub("%", "", $5); print $5}')"
  [[ "$pct" =~ ^[0-9]+$ ]] || continue
  [[ $pct -gt $worst ]] && { worst=$pct; where="$dir"; }
done
if   [[ $worst -ge $DISK_CRIT ]]; then problem "disk" "${worst}% of ${where} is used (critical at ${DISK_CRIT}%): free space now (docker system df; docker image prune; old backups in BACKUP_OUT_DIR)"
elif [[ $worst -ge $DISK_WARN ]]; then problem "disk" "${worst}% of ${where} is used (warning at ${DISK_WARN}%)"
else okay "disk" "${worst}% used at most"; fi

# ---- 4. CPU (load per core) and memory
cores="${NPROC:-$(nproc 2>/dev/null || echo 1)}"
if [[ -r "$PROC_DIR/loadavg" ]]; then
  load5="$(awk '{print $2}' "$PROC_DIR/loadavg")"
  if awk -v l="$load5" -v c="$cores" -v f="$LOAD_FACTOR" 'BEGIN {exit !(l / c >= f)}'; then problem "load" "the 5-minute load is $load5 on $cores core(s) (${LOAD_FACTOR}x the cores or more): something is saturating the CPU (top; docker stats --no-stream)"
  else okay "load" "5-minute load $load5 on $cores core(s)"; fi
fi
if [[ -r "$PROC_DIR/meminfo" ]]; then
  avail_pct="$(awk '/^MemTotal:/ {t = $2} /^MemAvailable:/ {a = $2} END {if (t > 0) printf "%d", a * 100 / t}' "$PROC_DIR/meminfo")"
  if [[ -n "$avail_pct" && $avail_pct -lt $MEM_MIN_PCT ]]; then problem "memory" "only ${avail_pct}% of memory is available (alert below ${MEM_MIN_PCT}%): a container may be leaking (docker stats --no-stream)"
  else okay "memory" "${avail_pct:-?}% available"; fi
fi

# ---- 5. database: answers, and is not running out of connections
if has docker; then
  db="$(container_of db)"
  if [[ -z "$db" ]]; then problem "database" "no database container in $PROJECT"
  elif ! docker exec "$db" healthcheck.sh --connect --innodb_initialized >/dev/null 2>&1; then problem "database" "the database does not answer its own health check (make logs ENV=$ENV_NAME SERVICE=db)"
  else
    stats="$(docker exec "$db" sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -N -e "SHOW GLOBAL STATUS LIKE \"Threads_connected\"; SHOW VARIABLES LIKE \"max_connections\""' 2>/dev/null)"
    used="$(awk '$1 == "Threads_connected" {print $2}' <<<"$stats")"; max="$(awk '$1 == "max_connections" {print $2}' <<<"$stats")"
    if [[ "$used" =~ ^[0-9]+$ && "$max" =~ ^[0-9]+$ && $max -gt 0 ]]; then
      if [[ $(( used * 100 / max )) -ge $DB_CONN_PCT ]]; then problem "database_connections" "$used of $max database connections are in use (alert at ${DB_CONN_PCT}%): a connection leak, or the traffic outgrew docs/capacity.md"
      else okay "database" "answers; $used of $max connections in use"; fi
    else okay "database" "answers (connection count unavailable)"; fi
  fi
fi

# ---- 6. errors since the last run: the API's logs (JSON, one object per line) and the proxy's 5xx responses
if has docker; then
  api="$(container_of api)"
  if [[ -n "$api" ]]; then
    errlines="$(docker logs --since "$SINCE" "$api" 2>&1 | grep -E '"LogLevel":"(Error|Critical)"' || true)"
    n="$(grep -c . <<<"$errlines")"; [[ -n "$errlines" ]] || n=0
    if [[ $n -ge $ERR_MAX ]]; then
      sample="$(sed -n 's/.*"Category":"\([^"]*\)","Message":"\([^"]*\)".*/\1: \2/p' <<<"$errlines" | sort | uniq -c | sort -rn | head -3 | sed 's/^ *//' | paste -sd';' -)"
      problem "api_errors" "$n error lines from the API in the last ${SINCE_MIN} min. Most frequent: ${sample:-unparsed lines} (make logs ENV=$ENV_NAME SERVICE=api)"
    else okay "api_errors" "$n error lines in the last ${SINCE_MIN} min"; fi
  fi
  proxy="$(container_of proxy)"
  if [[ -n "$proxy" && $MAINT == 0 ]]; then
    n5="$(docker logs --since "$SINCE" "$proxy" 2>&1 | grep -cE '"status":5[0-9][0-9]' || true)"; n5="${n5:-0}"
    if [[ $n5 -ge $ERR_MAX ]]; then problem "http_5xx" "$n5 responses with status 5xx in the last ${SINCE_MIN} min (make logs ENV=$ENV_NAME SERVICE=proxy)"
    else okay "http_5xx" "$n5 in the last ${SINCE_MIN} min"; fi
  fi
fi

# ---- 7. TLS certificate
if [[ "$base" == https://* && $MAINT == 0 ]] && has openssl; then
  host="${base#https://}"; host="${host%%/*}"
  end="$(echo | openssl s_client -servername "$host" -connect "$host:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | sed 's/^notAfter=//')"
  if [[ -n "$end" ]] && end_s="$(date -d "$end" +%s 2>/dev/null)"; then
    days=$(( (end_s - NOW) / 86400 ))
    [[ $days -ge $CERT_DAYS ]] && okay "certificate" "valid for $days more days" || problem "certificate" "the certificate of $host expires in $days day(s): Caddy should have renewed it at 30 (docs/domain-dns-tls-mail.md section 3)"
  else problem "certificate" "could not read the certificate of $host:443"; fi
fi

# ---- 8. backups (optional)
if [[ -n "${BACKUP_DIR:-}" ]]; then
  newest="$(find "$BACKUP_DIR" -maxdepth 1 -type f -printf '%T@\n' 2>/dev/null | sort -rn | head -1)"
  if [[ -z "$newest" ]]; then problem "backup" "there is no file in $BACKUP_DIR"
  else
    age_h=$(( (NOW - ${newest%.*}) / 3600 ))
    [[ $age_h -le $BACKUP_MAX_AGE_H ]] && okay "backup" "newest file is ${age_h} h old" || problem "backup" "the newest backup in $BACKUP_DIR is ${age_h} hours old (alert after ${BACKUP_MAX_AGE_H}): systemctl status jobhot-backup"
  fi
fi

# ---------------------------------------------------------------- tell the owner: once when it starts, again every REPEAT_MIN, and when it is over
lines=(); new_state=""; failed_send=0
for k in "${!ACTIVE[@]}"; do
  first="${S_FIRST[$k]:-$NOW}"; last="${S_LAST[$k]:-0}"
  if [[ -z "${S_FIRST[$k]:-}" ]]; then lines+=("PROBLEM: ${ACTIVE[$k]}"); last="$NOW"
  elif [[ $(( NOW - last )) -ge $(( REPEAT_MIN * 60 )) ]]; then lines+=("STILL: ${ACTIVE[$k]} (since $(date -u -d "@$first" +%H:%MZ))"); last="$NOW"; fi
  new_state+="$k"$'\t'"$first"$'\t'"$last"$'\t'"${ACTIVE[$k]}"$'\n'
done
for k in "${!S_FIRST[@]}"; do
  [[ "$k" == __run ]] && continue
  [[ -n "${ACTIVE[$k]+x}" ]] || lines+=("RECOVERED: ${S_MSG[$k]}")
done
if [[ ${#lines[@]} -gt 0 ]]; then
  msg="[jobhot $ENV_NAME @ $HOST] $(printf '%s\n' "${lines[@]}" | sort | paste -sd'|' - | sed 's/|/ | /g')"
  if ! send_alert "$(clean "$msg" 1500)"; then
    failed_send=1
    # the message did not reach anyone: forget that it was announced, so the next run tries again
    new_state=""; for k in "${!ACTIVE[@]}"; do new_state+="$k"$'\t'"${S_FIRST[$k]:-$NOW}"$'\t'"0"$'\t'"${ACTIVE[$k]}"$'\n'; done
  fi
fi
mkdir -p "$STATE_DIR" 2>/dev/null && printf '%s__run\t%s\t%s\t\n' "$new_state" "$NOW" "$NOW" >"$STATE_FILE.tmp" && mv "$STATE_FILE.tmp" "$STATE_FILE" || echo "monitor: cannot write $STATE_FILE: alerts will repeat every run" >&2

if [[ -n "${PING_URL:-}" ]] && has curl; then
  suffix=""; [[ ${#ACTIVE[@]} -gt 0 ]] && suffix="/fail"
  curl -fsS -m 15 --retry 2 -o /dev/null "${PING_URL%/}${suffix}" || echo "monitor: the ping to PING_URL failed" >&2
fi

echo "${#ACTIVE[@]} problem(s) active"
[[ ${#ACTIVE[@]} -eq 0 ]]
