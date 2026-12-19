#!/usr/bin/env bash
# DEP-10: tests deploy/monitor.sh against stand-ins for docker, df, curl, openssl and the alert command. They prove the monitor's logic (what is a problem, when you are told,
# when you are NOT told, what never goes into a message). They do not prove what a real Docker or Caddy prints: that is the owner's run (TEST.md, DEP-10).
#   bash scripts/test-monitor.sh
set -uo pipefail
cd "$(dirname "$0")/.."
MON="$PWD/deploy/monitor.sh"
PASS=0; FAIL=0
ok() { PASS=$((PASS+1)); echo "ok   $1"; }; bad() { FAIL=$((FAIL+1)); echo "FAIL $1"; [[ -n "${2:-}" ]] && echo "     $2"; }
has()   { [[ "$3" == *"$2"* ]] && ok "$1" || bad "$1" "missing: $2 in: ${3:0:400}"; }
hasnt() { [[ "$3" != *"$2"* ]] && ok "$1" || bad "$1" "unexpected: $2"; }
eq()    { [[ "$2" == "$3" ]] && ok "$1" || bad "$1" "got '$3', wanted '$2'"; }

fresh() { # a healthy server in a new directory
  W="$(mktemp -d)"; S="$W/s"; BIN="$W/bin"; mkdir -p "$S" "$BIN" "$W/proc" "$W/state"
  printf 'proxy|running|Up 3 days (healthy)\napi|running|Up 3 days (healthy)\ndb|running|Up 3 days (healthy)\nmigrate|exited|Exited (0) 3 days ago\n' >"$S/listing"
  echo "1.00 1.00 1.00 1/200 123" >"$W/proc/loadavg"; printf 'MemTotal: 1000000 kB\nMemAvailable: 600000 kB\n' >"$W/proc/meminfo"
  echo 200 >"$S/code_healthz"; echo 200 >"$S/code_root"; echo 30 >"$S/df_root"; echo 30 >"$S/df_docker"
  date -u -d '+60 days' '+%b %e %H:%M:%S %Y GMT' >"$S/notafter"
  printf 'Threads_connected\t10\nmax_connections\t151\n' >"$S/dbstats"; echo 0 >"$S/db_rc"
  : >"$S/logs-api"; : >"$S/logs-proxy"; : >"$S/calls"; : >"$S/alerts"; : >"$S/curl.log"
  cat >"$BIN/docker" <<'X'
#!/usr/bin/env bash
echo "docker $*" >>"$S/calls"
case "$1" in
  ps) if [[ "$*" == *"{{.Names}}"* ]]; then svc="$(grep -o 'service=[a-z]*' <<<"$*" | cut -d= -f2)"; grep -q "^$svc|" "$S/listing" && echo "jobhot-prod-$svc-1"; else cat "$S/listing"; fi ;;
  info) echo /var/lib/docker ;;
  exec) if [[ "$3" == healthcheck.sh ]]; then exit "$(cat "$S/db_rc")"; else cat "$S/dbstats"; fi ;;
  logs) n="${@: -1}"; cat "$S/logs-$(sed 's/jobhot-prod-\(.*\)-1/\1/' <<<"$n")" ;;
esac
X
  cat >"$BIN/df" <<'X'
#!/usr/bin/env bash
d="${@: -1}"; f=docker; [[ "$d" == / ]] && f=root
echo "Filesystem 1024-blocks Used Available Capacity Mounted"; echo "x 100 50 50 $(cat "$S/df_$f")% $d"
X
  cat >"$BIN/curl" <<'X'
#!/usr/bin/env bash
url="${@: -1}"; echo "$url" >>"$S/curl.log"
if [[ "$*" == *"-w"* ]]; then f=healthz; [[ "$url" == */healthz ]] || f=root; cat "$S/code_$f"; [[ "$(cat "$S/code_$f")" == 200 ]]; else [[ ! -f "$S/ping_rc" ]]; fi
X
  cat >"$BIN/openssl" <<'X'
#!/usr/bin/env bash
case "$1" in s_client) echo cert ;; x509) echo "notAfter=$(cat "$S/notafter")" ;; esac
X
  cat >"$W/alert" <<'X'
#!/usr/bin/env bash
[[ -f "$S/alert_rc" ]] && exit 1
printf '%s\n' "${@: -1}" >>"$S/alerts"
X
  chmod +x "$BIN"/* "$W/alert"
  export S W PATH="$BIN:$PATH"
  export MONITOR_ENV_FILE=/nonexistent STATE_DIR="$W/state" PROC_DIR="$W/proc" NPROC=2 ENV_NAME=prod MONITOR_URL=https://jobhot.test ALERT_CMD="$W/alert" PING_URL=https://ping.test/abc
  unset BACKUP_DIR REPEAT_MIN MAINT_MAX_H ERR_MAX
}
run() { bash "$MON" 2>&1; }
alerts() { cat "$S/alerts"; }
nalerts() { grep -c . "$S/alerts" || true; }

# 1. a healthy server: silent, pings success
fresh; out="$(run)"; rc=$?
eq "all well: exit 0" 0 "$rc"; has "all well: says so" "0 problem(s) active" "$out"; eq "all well: nobody is told" 0 "$(nalerts)"
has "all well: the success ping is sent" "https://ping.test/abc" "$(cat "$S/curl.log")"; hasnt "all well: not the /fail ping" "/abc/fail" "$(cat "$S/curl.log")"

# 2. the site is down: told once, not again, then told it is over
fresh; echo 503 >"$S/code_healthz"
out="$(run)"; rc=$?
eq "site down: exit 1" 1 "$rc"; has "site down: the alert names the URL and the reason" "https://jobhot.test/healthz answered '503'" "$(alerts)"; has "site down: it starts with PROBLEM" "PROBLEM:" "$(alerts)"
has "site down: the failing ping is sent" "https://ping.test/abc/fail" "$(cat "$S/curl.log")"
run >/dev/null; eq "still down: no second alert" 1 "$(nalerts)"
echo 200 >"$S/code_healthz"; run >/dev/null; eq "back up: one more alert" 2 "$(nalerts)"; has "back up: it says RECOVERED" "RECOVERED:" "$(tail -1 "$S/alerts")"
run >/dev/null; eq "and then silence" 2 "$(nalerts)"

# 3. a problem that stays is repeated after REPEAT_MIN
fresh; echo 503 >"$S/code_root"; run >/dev/null; REPEAT_MIN=0 run >/dev/null
eq "a lasting problem is announced again after REPEAT_MIN" 2 "$(nalerts)"; has "the repeat says STILL" "STILL:" "$(tail -1 "$S/alerts")"

# 4. maintenance mode: no public checks, no 5xx count, but a reminder when forgotten
fresh; echo 503 >"$S/code_healthz"; mkdir -p "$W/state/maintenance-prod"; touch "$W/state/maintenance-prod/on"
out="$(run)"; rc=$?; eq "maintenance on: a 503 is not a problem" 0 "$rc"; eq "maintenance on: nobody is woken" 0 "$(nalerts)"; has "maintenance on: it says why it skipped" "maintenance mode is ON" "$out"
touch -d '-6 hours' "$W/state/maintenance-prod/on"; run >/dev/null
has "maintenance left on for 6 hours: reminded" "maintenance mode has been on for 6 hours" "$(alerts)"

# 5. disk
fresh; echo 85 >"$S/df_docker"; run >/dev/null; has "disk 85%: warning with the path" "85% of /var/lib/docker is used (warning at 80%)" "$(alerts)"
fresh; echo 95 >"$S/df_root"; run >/dev/null; has "disk 95%: critical" "95% of / is used (critical at 90%)" "$(alerts)"
fresh; echo 79 >"$S/df_root"; run >/dev/null; eq "disk 79%: quiet" 0 "$(nalerts)"

# 6. CPU and memory
fresh; echo "6.00 5.50 5.00 1/200 1" >"$W/proc/loadavg"; run >/dev/null; has "load 5.5 on 2 cores: overloaded" "5-minute load is 5.50 on 2 core(s)" "$(alerts)"
fresh; echo "3.00 3.00 3.00 1/200 1" >"$W/proc/loadavg"; run >/dev/null; eq "load 3 on 2 cores (1.5 per core): quiet" 0 "$(nalerts)"
fresh; printf 'MemTotal: 1000000 kB\nMemAvailable: 50000 kB\n' >"$W/proc/meminfo"; run >/dev/null; has "5% memory left: alert" "only 5% of memory is available" "$(alerts)"

# 7. containers
fresh; sed -i 's/^api|.*/api|running|Up 3 days (unhealthy)/' "$S/listing"; run >/dev/null; has "an unhealthy API is named" "api(Up 3 days (unhealthy))" "$(alerts)"
fresh; sed -i 's/^db|.*/db|exited|Exited (137) 1 minute ago/' "$S/listing"; run >/dev/null; has "a stopped database is named" "db(Exited (137)" "$(alerts)"
fresh; sed -i 's/^migrate|.*/migrate|exited|Exited (1) 3 days ago/' "$S/listing"; run >/dev/null; has "a failed migrate is a problem" "migrate(Exited (1)" "$(alerts)"
fresh; sed -i 's/^proxy|.*/proxy|running|Up 5 seconds (health: starting)/' "$S/listing"; run >/dev/null; has "a proxy that is still starting is a problem if it stays so" "proxy(Up 5 seconds (health: starting))" "$(alerts)"
fresh; : >"$S/listing"; run >/dev/null; has "no containers at all is named" "no container of the project jobhot-prod exists" "$(alerts)"

# 8. database
fresh; echo 1 >"$S/db_rc"; run >/dev/null; has "a database that fails its health check" "does not answer its own health check" "$(alerts)"
fresh; printf 'Threads_connected\t130\nmax_connections\t151\n' >"$S/dbstats"; run >/dev/null; has "130 of 151 connections" "130 of 151 database connections are in use" "$(alerts)"

# 9. errors: counted since the last run, reduced to category and message, never the exception or state
fresh
for i in 1 2 3 4; do echo '{"Timestamp":"t","EventId":0,"LogLevel":"Error","Category":"JobHot.Api.Errors","Message":"Unhandled exception","Exception":"System.InvalidOperationException: password=hunter2 at ...","State":{"Message":"x","email":"a@b.test"}}' >>"$S/logs-api"; done
echo '{"Timestamp":"t","LogLevel":"Information","Category":"X","Message":"fine"}' >>"$S/logs-api"
run >/dev/null; eq "4 errors with the limit at 5: quiet" 0 "$(nalerts)"
echo '{"Timestamp":"t","EventId":0,"LogLevel":"Critical","Category":"JobHot.Email","Message":"Mail queue stopped","State":{}}' >>"$S/logs-api"
rm -f "$W/state/monitor-prod.state"; run >/dev/null
has "5 errors: alert with the count" "5 error lines from the API" "$(alerts)"; has "it names the most frequent message first" "4 JobHot.Api.Errors: Unhandled exception" "$(alerts)"
hasnt "it never contains the exception text" "hunter2" "$(alerts)"; hasnt "nor the State of the line" "a@b.test" "$(alerts)"
fresh; for i in 1 2 3 4 5 6; do echo '{"status":502,"request":{"uri":"/api/v1/jobs?q=secret"}}' >>"$S/logs-proxy"; done; run >/dev/null
has "6 responses with 5xx" "6 responses with status 5xx" "$(alerts)"; hasnt "without any path or query" "secret" "$(alerts)"
fresh; touch "$W/x"; run >/dev/null; sleep 1; run >/dev/null
has "the log window follows the time since the last run" "--since 1m" "$(grep 'docker logs' "$S/calls" | tail -1)"

# 10. certificate and backups
fresh; date -u -d '+5 days' '+%b %e %H:%M:%S %Y GMT' >"$S/notafter"; run >/dev/null; has "a certificate with 5 days left" "expires in 5 day(s)" "$(alerts)"
fresh; mkdir "$W/bk"; touch -d '-50 hours' "$W/bk/a.gpg"; BACKUP_DIR="$W/bk" run >/dev/null; has "a 50-hour-old backup" "50 hours old" "$(alerts)"
fresh; mkdir "$W/bk"; touch "$W/bk/a.gpg"; BACKUP_DIR="$W/bk" run >/dev/null; eq "a fresh backup: quiet" 0 "$(nalerts)"

# 11. the alert path itself
fresh; echo 503 >"$S/code_healthz"; touch "$S/alert_rc"; run >/dev/null; eq "a failing alert command sends nothing" 0 "$(nalerts)"
rm "$S/alert_rc"; run >/dev/null; eq "and the next run tries again" 1 "$(nalerts)"
fresh; echo 503 >"$S/code_healthz"; out="$(ALERT_CMD= run)"; has "no ALERT_CMD: says nobody was told" "ALERT_CMD is not set" "$out"
fresh; out="$(bash "$MON" --test 2>&1)"; rc=$?; eq "--test exits 0" 0 "$rc"; has "--test sends a message" "test message" "$(alerts)"
fresh; echo 503 >"$S/code_healthz"; run >/dev/null; has "several findings go out as ONE message" "healthz" "$(alerts)"
fresh; echo 503 >"$S/code_healthz"; echo 503 >"$S/code_root"; echo 95 >"$S/df_root"; run >/dev/null; eq "three findings: one message" 1 "$(nalerts)"

# 12. a settings file others can read is refused
fresh; echo "ALERT_CMD=x" >"$W/m.env"; chmod 644 "$W/m.env"; out="$(MONITOR_ENV_FILE="$W/m.env" bash "$MON" 2>&1)"; rc=$?
eq "a world-readable settings file: exit 2" 2 "$rc"; has "and says chmod 600" "chmod 600" "$out"

echo; echo "$PASS passed, $FAIL failed"; [[ $FAIL == 0 ]]
