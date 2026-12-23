#!/usr/bin/env bash
# Tests of deploy/ops.sh (DEP-09) against a stand-in `docker` and `curl` that only record what they were asked to do. They prove the script's own logic
# (argument guards, the production gates, which tag goes to compose, the release history, rollback, the automatic rollback after a failed check).
# They do NOT prove that a real compose stack comes up: that needs DEP-01/02/03 and a Docker host, and is a separate step.
set -uo pipefail
cd "$(dirname "$0")/.."
OPS="$PWD/deploy/ops.sh"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
mkdir -p "$W/bin" "$W/state"
cat > "$W/bin/docker" <<'S'
#!/usr/bin/env bash
echo "docker $* [JOBHOT_TAG=${JOBHOT_TAG:-}]" >> "$SHIM_LOG"
if [[ "$*" == *" pull"* && -n "${SHIM_PULL_FAILS:-}" ]]; then echo "pull access denied" >&2; exit 1; fi
if [[ "$*" == *" exec "* && -n "${SHIM_READY_FAILS:-}" ]]; then echo "wget: server returned error: HTTP/1.1 503" >&2; exit 1; fi
if [[ "$*" == *" up "* && -n "${SHIM_UP_FAILS_FOR:-}" && "${JOBHOT_TAG:-}" == "$SHIM_UP_FAILS_FOR" ]]; then echo "service api is unhealthy" >&2; exit 1; fi
exit 0
S
cat > "$W/bin/curl" <<'S'
#!/usr/bin/env bash
echo "curl $*" >> "$SHIM_LOG"
[[ -f "$SHIM_CURL_FAIL" ]] && exit 22
exit 0
S
chmod +x "$W/bin/docker" "$W/bin/curl"
echo "services: {}" > "$W/compose.yml"
printf 'X=1\n' > "$W/staging.env"; chmod 600 "$W/staging.env"
cp "$W/staging.env" "$W/prod.env"; chmod 600 "$W/prod.env"
export SHIM_LOG="$W/log" SHIM_CURL_FAIL="$W/curl-fail" PATH="$W/bin:$PATH"
export COMPOSE_FILE="$W/compose.yml" STATE_DIR="$W/state" COMPOSE_OVERRIDE="$W/none.yml" NO_PULL=0
# The real scripts/smoke-deploy.sh is exercised by smoke-deploy.test.sh; here it is switched off except in the DEP-14 section, which swaps in a stub.
export SMOKE_FULL=0 READY_DELAY=0

PASS=0; FAIL=0
ok() { PASS=$((PASS + 1)); echo "ok   $1"; }
bad() { FAIL=$((FAIL + 1)); echo "FAIL $1"; [[ -n "${2:-}" ]] && echo "     $2"; }
reset() { : > "$SHIM_LOG"; rm -f "$W/curl-fail"; rm -rf "$W/state"; mkdir -p "$W/state"; unset SHIM_UP_FAILS_FOR SHIM_READY_FAILS CONFIRM SMOKE_URL SMOKE_EMAIL SMOKE_PASSWORD SMOKE_CREATE TAG SERVICE TAIL; }
has() { if grep -qF -- "$2" <<<"${3:-$LAST}"; then ok "$1"; else bad "$1" "missing: $2"; fi; }
hasnt() { if grep -qF -- "$2" <<<"${3:-$LAST}"; then bad "$1" "unexpected: $2"; else ok "$1"; fi; }
logtxt() { cat "$SHIM_LOG"; }

# ---- guards
reset
out="$(ENV=staging ENV_FILE="$W/staging.env" bash "$OPS" 2>&1 </dev/null)"; st=$?; [[ $st != 0 ]] && ok "no command is refused" || bad "no command accepted"
out="$(ENV=staging ENV_FILE="$W/staging.env" bash "$OPS" nonsense 2>&1 </dev/null)"; has "unknown command is named" "unknown command 'nonsense'" "$out"
out="$(bash "$OPS" deploy 2>&1 </dev/null)"; has "ENV is required" "ENV must be staging or prod" "$out"
out="$(ENV=dev bash "$OPS" deploy 2>&1 </dev/null)"; has "ENV must be staging or prod" "ENV must be staging or prod" "$out"
out="$(ENV=staging COMPOSE_FILE="$W/missing.yml" ENV_FILE="$W/staging.env" bash "$OPS" deploy 2>&1 </dev/null)"; has "a missing compose file says DEP-03 is not there" "DEP-03" "$out"
out="$(ENV=staging ENV_FILE="$W/nope.env" bash "$OPS" deploy 2>&1 </dev/null)"; has "a missing env file is named" "nope.env not found" "$out"
chmod 644 "$W/staging.env"; out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=t1 bash "$OPS" deploy 2>&1 </dev/null)"; has "an env file others can read is refused" "chmod 600" "$out"; chmod 600 "$W/staging.env"
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG='bad tag;rm' bash "$OPS" deploy 2>&1 </dev/null)"; has "a tag with spaces or shell characters is refused" "not a valid image tag" "$out"
[[ ! -s "$SHIM_LOG" ]] && ok "no docker call happened for any refused command" || bad "docker was called for a refused command" "$(logtxt)"

# ---- staging safety (DEP-15)
reset
S1="$W/stg.env"; P1="$W/prod-real.env"
printf 'SITE_ADDRESS=staging.jobhot.test\nSecurity__HashKey=stagingKeyAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\nMARIADB_PASSWORD=stg-db-password-1\nEmail__Smtp__User=staging-mail\n' > "$S1"; chmod 600 "$S1"
printf 'SITE_ADDRESS=jobhot.test\nSecurity__HashKey=prodKeyBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=\nMARIADB_PASSWORD=prod-db-password-9\nEmail__Smtp__User=staging-mail\n' > "$P1"; chmod 600 "$P1"
out="$(ENV=staging ENV_FILE="$S1" PROD_ENV_FILE="$P1" TAG=s1 bash "$OPS" deploy 2>&1 </dev/null)"; st=$?
[[ $st == 0 ]] && ok "staging with its own secrets, domain and database account is accepted (a dummy mail user that happens to match is not a secret)" || bad "own-secrets staging refused" "$out"
printf 'SITE_ADDRESS=staging.jobhot.test\nSecurity__HashKey=prodKeyBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=\nMARIADB_PASSWORD=stg-db-password-1\n' > "$S1"
out="$(ENV=staging ENV_FILE="$S1" PROD_ENV_FILE="$P1" TAG=s1 bash "$OPS" deploy 2>&1 </dev/null)"; has "a staging hash key copied from production is refused, naming the setting" "shares a value with" "$out"; has "the refusal names Security__HashKey" "Security__HashKey" "$out"; hasnt "the refusal never prints the value" "prodKeyBBBB" "$out"
printf 'SITE_ADDRESS=staging.jobhot.test\nErrorTracking__Dsn=https://prodkeyCCCCCC@o1.ingest.test/9\nMARIADB_PASSWORD=stg-db-password-1\n' > "$S1"
grep -q ErrorTracking__Dsn "$P1" || printf 'ErrorTracking__Dsn=https://prodkeyCCCCCC@o1.ingest.test/9\n' >> "$P1"
out="$(ENV=staging ENV_FILE="$S1" PROD_ENV_FILE="$P1" TAG=s1 bash "$OPS" deploy 2>&1 </dev/null)"; has "a staging error-tracker DSN copied from production is refused (DEP-22)" "ErrorTracking__Dsn" "$out"; hasnt "the refusal never prints the DSN" "prodkeyCCCCCC" "$out"
printf 'SITE_ADDRESS=jobhot.test\nSecurity__HashKey=stagingKeyAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\n' > "$S1"
out="$(ENV=staging ENV_FILE="$S1" PROD_ENV_FILE="$P1" TAG=s1 bash "$OPS" deploy 2>&1 </dev/null)"; has "staging on the production domain is refused" "SITE_ADDRESS" "$out"
: > "$SHIM_LOG"
out="$(ENV=staging ENV_FILE="$S1" COMPOSE_FILE=deploy/docker-compose.yml COMPOSE_OVERRIDE="$W/none.yml" TAG=s1 bash "$OPS" deploy 2>&1 </dev/null)"; has "staging without the fake-mail override is refused" "fake-mail override" "$out"
out="$(ENV=staging ENV_FILE="$S1" COMPOSE_FILE=deploy/docker-compose.yml COMPOSE_OVERRIDE="$W/none.yml" bash "$OPS" logs 2>&1 </dev/null)"; hasnt "logs do not need the override check" "fake-mail override" "x$out"
out="$(ENV=prod ENV_FILE="$W/prod.env" COMPOSE_FILE=deploy/docker-compose.yml COMPOSE_OVERRIDE="$W/none.yml" CONFIRM=prod TAG=p1 bash "$OPS" deploy 2>&1 </dev/null)"; hasnt "production never needs the staging override" "fake-mail override" "$out"
[[ -z "$(grep -F "up -d" "$SHIM_LOG" | grep -F "$S1")" ]] && ok "no stack was started for any refused staging deploy" || bad "a refused staging deploy still started a stack"

# values are read exactly: quotes stripped once, "=" inside a value kept, comments skipped (the staging guard and the smoke settings both depend on it)
printf 'A="quoted value"\nB='"'"'single'"'"'\nexport C=plain\n# D=1\nE=a=b\n' > "$W/pairs.env"
pairs="$(source <(sed -n '/^env_pairs()/p' "$OPS"); env_pairs "$W/pairs.env" | tr '\t' '=' | paste -sd'|' -)"
[[ "$pairs" == 'A=quoted value|B=single|C=plain|E=a=b' ]] && ok "env files are parsed exactly (quotes, export, comments, '=' in a value)" || bad "env file parsing" "$pairs"

# ---- deploy and release history
reset
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" deploy >/dev/null 2>&1 </dev/null
L="$(logtxt)"
has "pulls the images" "compose -p jobhot-staging --env-file $W/staging.env -f $W/compose.yml pull [JOBHOT_TAG=v1]" "$L"
has "starts the stack and waits for healthy services" "up -d --remove-orphans --wait --wait-timeout 180 [JOBHOT_TAG=v1]" "$L"
has "records the release" " deploy v1" "$(cat "$W/state/staging.releases")"
reset
NO_PULL=1 ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" deploy >/dev/null 2>&1 </dev/null
hasnt "NO_PULL=1 skips the pull" " pull" "$(logtxt)"
reset
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 WAIT=30 bash "$OPS" deploy >/dev/null 2>&1 </dev/null
has "WAIT sets the health timeout" "--wait-timeout 30" "$(logtxt)"
reset
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" deploy 2>&1 </dev/null)"; has "SMOKE_URL unset says so" "SMOKE_URL is not set" "$out"
hasnt "no curl without SMOKE_URL" "curl" "$(logtxt)"

# ---- rollback
reset
for t in v1 v2; do ENV=staging ENV_FILE="$W/staging.env" TAG=$t bash "$OPS" deploy >/dev/null 2>&1 </dev/null; done
: > "$SHIM_LOG"
out="$(ENV=staging ENV_FILE="$W/staging.env" bash "$OPS" rollback 2>&1 </dev/null)"; st=$?
[[ $st == 0 ]] && ok "rollback with no TAG succeeds" || bad "rollback exit $st" "$out"
has "rollback starts the previous tag" "up -d --remove-orphans --wait --wait-timeout 180 [JOBHOT_TAG=v1]" "$(logtxt)"
has "rollback says migrations are not undone" "NOT undone" "$out"
has "rollback is recorded" " rollback v1" "$(cat "$W/state/staging.releases")"
out="$(ENV=staging ENV_FILE="$W/staging.env" bash "$OPS" rollback 2>&1 </dev/null)"; has "a second rollback goes forward again (previous of v1 is v2)" "starting jobhot-staging at v2" "$out"
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=v2 bash "$OPS" rollback 2>&1 </dev/null)"; has "rolling back to the current tag is refused" "already the current release" "$out"
reset
out="$(ENV=staging ENV_FILE="$W/staging.env" bash "$OPS" rollback 2>&1 </dev/null)"; st=$?
[[ $st != 0 ]] && ok "rollback with no history fails" || bad "rollback with no history succeeded"; has "and says why" "no earlier release" "$out"
reset
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" deploy >/dev/null 2>&1 </dev/null
out="$(ENV=staging ENV_FILE="$W/staging.env" bash "$OPS" rollback 2>&1 </dev/null)"; has "one release only: nothing to go back to" "no earlier release" "$out"
reset
for t in v1 v2; do ENV=staging ENV_FILE="$W/staging.env" TAG=$t bash "$OPS" deploy >/dev/null 2>&1 </dev/null; done
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" rollback >/dev/null 2>&1 </dev/null
: > "$SHIM_LOG"
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" deploy >/dev/null 2>&1 </dev/null
has "deploying the same tag again is allowed (and re-applies it)" "JOBHOT_TAG=v1" "$(logtxt)"

reset
for t in v1 v2 v2; do ENV=staging ENV_FILE="$W/staging.env" TAG=$t bash "$OPS" deploy >/dev/null 2>&1 </dev/null; done
out="$(ENV=staging ENV_FILE="$W/staging.env" bash "$OPS" rollback 2>&1 </dev/null)"; has "re-deploying the current tag does not hide the release before it" "starting jobhot-staging at v1" "$out"

# ---- the check after the start
reset
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 SMOKE_URL=https://staging.example bash "$OPS" deploy >/dev/null 2>&1 </dev/null
has "checks the site and the API" "https://staging.example/api/v1/jobs" "$(logtxt)"
has "retries while the stack settles" "--retry 8" "$(logtxt)"
reset
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" deploy >/dev/null 2>&1 </dev/null
touch "$W/curl-fail"; : > "$SHIM_LOG"
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=v2 SMOKE_URL=https://staging.example bash "$OPS" deploy 2>&1 </dev/null)"; st=$?
[[ $st != 0 ]] && ok "a failed check makes the deploy fail" || bad "a failed check did not fail the deploy"
has "and puts the previous tag back" "JOBHOT_TAG=v1" "$(logtxt)"
has "says so" "back on v1" "$out"
has "records the automatic rollback" " rollback-auto v1" "$(cat "$W/state/staging.releases")"
hasnt "the failed tag is not recorded as a release" " deploy v2" "$(cat "$W/state/staging.releases")"
reset; touch "$W/curl-fail"
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=v1 SMOKE_URL=https://staging.example bash "$OPS" deploy 2>&1 </dev/null)"; st=$?
[[ $st != 0 ]] && ok "a failed first deploy fails" || bad "failed first deploy succeeded"; has "and says there is nothing to go back to" "no earlier release" "$out"
reset
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" deploy >/dev/null 2>&1 </dev/null
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=v2 SHIM_UP_FAILS_FOR=v2 bash "$OPS" deploy 2>&1 </dev/null)"; st=$?
[[ $st != 0 ]] && ok "compose failing to become healthy fails the deploy" || bad "unhealthy stack deployed"
hasnt "and nothing is recorded for it" " deploy v2" "$(cat "$W/state/staging.releases")"
# Found by the real `docker compose` run of 2026-12-15: `up --wait` itself fails when a service never turns healthy, and the script used to stop there with the site down.
has "and the previous tag is put back (not left on the broken one)" "back on v1" "$out"
has "the automatic rollback is recorded" " rollback-auto v1" "$(cat "$W/state/staging.releases")"
reset
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=v1 SHIM_UP_FAILS_FOR=v1 bash "$OPS" deploy 2>&1 </dev/null)"; st=$?
[[ $st != 0 ]] && ok "an unhealthy first deploy fails and says there is nothing to go back to" || bad "unhealthy first deploy succeeded"; has "with the reason" "did not become healthy and there is no earlier release" "$out"
reset
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" deploy >/dev/null 2>&1 </dev/null; : > "$SHIM_LOG"
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=v2 SHIM_PULL_FAILS=1 bash "$OPS" deploy 2>&1 </dev/null)"; st=$?
[[ $st != 0 ]] && ok "a failed pull fails the deploy" || bad "failed pull deployed"; has "and says the running stack was not touched" "was not touched" "$out"
hasnt "and starts nothing" " up " "$(logtxt)"
reset
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" deploy >/dev/null 2>&1 </dev/null
touch "$W/curl-fail"
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=v2 SMOKE_URL=https://x.example SHIM_UP_FAILS_FOR=none bash "$OPS" rollback 2>&1 </dev/null)"; st=$?
[[ $st != 0 ]] && ok "a rollback that fails its check says so" || bad "failed check after rollback succeeded"

# ---- production gates
reset
out="$(ENV=prod ENV_FILE="$W/prod.env" bash "$OPS" deploy 2>&1 </dev/null)"; has "prod needs an explicit TAG" "explicit TAG" "$out"
out="$(ENV=prod ENV_FILE="$W/prod.env" TAG=v1 bash "$OPS" deploy 2>&1 </dev/null)"; has "prod without confirmation and without a terminal is refused" "CONFIRM=prod" "$out"
[[ ! -s "$SHIM_LOG" ]] && ok "nothing was started" || bad "prod started without confirmation" "$(logtxt)"
out="$(ENV=prod ENV_FILE="$W/prod.env" TAG=v1 CONFIRM=staging bash "$OPS" deploy 2>&1 </dev/null)"; has "the wrong confirmation word is refused" "CONFIRM=prod" "$out"
out="$(ENV=prod ENV_FILE="$W/prod.env" TAG=v1 CONFIRM=prod bash "$OPS" deploy 2>&1 </dev/null)"; has "prod with CONFIRM=prod deploys into its own project" "starting jobhot-prod at v1" "$out"
ENV=prod ENV_FILE="$W/prod.env" TAG=v2 CONFIRM=prod bash "$OPS" deploy >/dev/null 2>&1 </dev/null
out="$(ENV=prod ENV_FILE="$W/prod.env" bash "$OPS" rollback 2>&1 </dev/null)"; has "prod rollback needs confirmation too" "CONFIRM=prod" "$out"
out="$(ENV=prod ENV_FILE="$W/prod.env" CONFIRM=prod bash "$OPS" rollback 2>&1 </dev/null)"; has "prod rollback with CONFIRM=prod works" "starting jobhot-prod at v1" "$out"
[[ ! -e "$W/state/staging.releases" ]] && ok "staging and prod keep separate histories" || bad "history shared between environments"

# ---- DEP-14: after every deploy: /health/ready inside the API container, then the full smoke test on the public address; a failure of either rolls back
reset
ENV=staging ENV_FILE="$W/staging.env" TAG=v1 bash "$OPS" deploy >/dev/null 2>&1 </dev/null
mkdir -p "$W/repo/scripts" "$W/repo/deploy"
printf '#!/usr/bin/env bash\necho "full-smoke url=$SMOKE_URL email=${SMOKE_EMAIL:-} create=${SMOKE_CREATE:-} pw=${SMOKE_PASSWORD:+set}" >> "$SHIM_LOG"\n[[ -f "$SHIM_FULL_FAIL" ]] && exit 1\nexit 0\n' > "$W/repo/scripts/smoke-deploy.sh"
OPS_COPY="$W/repo/deploy/ops.sh"; cp "$OPS" "$OPS_COPY"; export SHIM_FULL_FAIL="$W/full-fail"; unset SMOKE_FULL
: > "$SHIM_LOG"
ENV=staging ENV_FILE="$W/staging.env" TAG=v2 SMOKE_URL=https://staging.example bash "$OPS_COPY" deploy >/dev/null 2>&1 </dev/null
has "the full smoke test runs on every deploy, without SMOKE_FULL" "full-smoke url=https://staging.example" "$(logtxt)"
has "/health/ready is asked inside the API container" "exec -T api wget -q -O /dev/null http://127.0.0.1:8080/health/ready" "$(logtxt)"
: > "$SHIM_LOG"
ENV=staging ENV_FILE="$W/staging.env" TAG=v3 SMOKE_FULL=0 SMOKE_URL=https://staging.example bash "$OPS_COPY" deploy >/dev/null 2>&1 </dev/null
hasnt "SMOKE_FULL=0 turns the full smoke test off" "full-smoke" "$(logtxt)"
: > "$SHIM_LOG"
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=v4 SMOKE_URL=https://staging.example SHIM_READY_FAILS=1 READY_TRIES=2 bash "$OPS_COPY" deploy 2>&1 </dev/null)"; st=$?
[[ $st != 0 ]] && ok "a /health/ready that never answers fails the deploy" || bad "unready API did not fail the deploy"
has "and puts the previous tag back" "JOBHOT_TAG=v3" "$(logtxt)"; has "and says why" "/health/ready" "$out"; hasnt "and never reaches the public check" "full-smoke" "$(logtxt)"
touch "$W/full-fail"; : > "$SHIM_LOG"
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=v5 SMOKE_URL=https://staging.example bash "$OPS_COPY" deploy 2>&1 </dev/null)"; st=$?
[[ $st != 0 ]] && ok "a failing full smoke test fails the deploy" || bad "failing full smoke test did not fail the deploy"
has "and puts the previous tag back" "JOBHOT_TAG=v3" "$(logtxt)"; has "and says so" "back on v3" "$out"
rm -f "$W/full-fail"
# where the address and the staging account come from
printf 'SITE_ADDRESS=staging.jobhot.test\nSMOKE_EMAIL=smoke@staging.invalid\nSMOKE_PASSWORD=Smoke-pass-1\nSMOKE_CREATE=1\n' > "$W/smoke.env"; chmod 600 "$W/smoke.env"
: > "$SHIM_LOG"
ENV=staging ENV_FILE="$W/smoke.env" TAG=v6 PROD_ENV_FILE="$W/none.env" COMPOSE_OVERRIDE="$W/none.yml" bash "$OPS_COPY" deploy >/dev/null 2>&1 </dev/null
has "SMOKE_URL defaults to https://<SITE_ADDRESS>" "full-smoke url=https://staging.jobhot.test" "$(logtxt)"
has "staging passes the smoke account and SMOKE_CREATE from the env file" "email=smoke@staging.invalid create=1 pw=set" "$(logtxt)"
: > "$SHIM_LOG"
ENV=prod ENV_FILE="$W/smoke.env" CONFIRM=prod TAG=v6 bash "$OPS_COPY" deploy >/dev/null 2>&1 </dev/null
has "production is smoke-tested at its address too" "full-smoke url=https://staging.jobhot.test" "$(logtxt)"
has "but never gets a smoke account (production is not logged into)" "email= create= pw=" "$(logtxt)"

# ---- logs
reset
ENV=staging ENV_FILE="$W/staging.env" bash "$OPS" logs >/dev/null 2>&1 </dev/null
has "logs follows with a tail" "logs -f --tail 200" "$(logtxt)"
: > "$SHIM_LOG"
ENV=staging ENV_FILE="$W/staging.env" SERVICE=api TAIL=50 bash "$OPS" logs >/dev/null 2>&1 </dev/null
has "logs can pick a service and a length" "logs -f --tail 50 api" "$(logtxt)"
: > "$SHIM_LOG"
ENV=prod ENV_FILE="$W/prod.env" bash "$OPS" logs >/dev/null 2>&1 </dev/null
has "reading logs needs no confirmation, even for prod" "logs -f" "$(logtxt)"

# ---- maintenance mode (DEP-10)
reset
mo() { ENV="$1" ENV_FILE="$W/$1.env" MODE="$2" "${@:3}" bash "$OPS" maintenance 2>&1 </dev/null; }
out="$(mo staging status)"; has "maintenance starts off" "maintenance: off (staging)" "$out"
out="$(mo staging on)"; has "staging maintenance on is announced" "maintenance mode is ON for staging" "$out"
[[ -e "$W/state/maintenance-staging/on" ]] && ok "the flag file is in the folder the proxy mounts" || bad "no flag file"
[[ ! -e "$W/state/maintenance-prod/on" ]] && ok "production's flag is separate from staging's" || bad "flag leaked to prod"
has "status says on" "maintenance: ON (staging)" "$(mo staging status)"
out="$(mo staging off)"; [[ ! -e "$W/state/maintenance-staging/on" ]] && ok "off removes the flag" || bad "flag stayed"
out="$(mo prod on)"; has "prod maintenance on needs CONFIRM=prod" "without CONFIRM=prod" "$out"; [[ ! -e "$W/state/maintenance-prod/on" ]] && ok "and made no flag" || bad "prod flag made without confirm"
out="$(mo prod on env CONFIRM=prod)"; [[ -e "$W/state/maintenance-prod/on" ]] && ok "prod maintenance on with CONFIRM=prod" || bad "prod on failed" "$out"
out="$(mo prod off)"; [[ ! -e "$W/state/maintenance-prod/on" ]] && ok "turning it OFF needs no confirmation (it only ever makes the site more available)" || bad "off needed confirm"
out="$(mo staging sideways)"; has "an unknown mode is refused" "usage: make maintenance" "$out"
has "switches are logged" " on " "$(cat "$W/state/staging.maintenance")"
mo staging on >/dev/null; : > "$SHIM_LOG"
out="$(ENV=staging ENV_FILE="$W/staging.env" TAG=m1 bash "$OPS" deploy 2>&1 </dev/null)"; st=$?
[[ $st == 0 ]] && ok "a deploy still works while maintenance is on" || bad "deploy failed in maintenance" "$out"
has "and says why the public check is skipped" "maintenance mode is ON" "$out"
hasnt "the release history is not polluted by the switches" "maintenance" "$(cat "$W/state/staging.releases")"
has "compose is given the folder to mount" "export MAINTENANCE_DIR" "$(cat "$OPS")"

echo
echo "$PASS passed, $FAIL failed"
[[ "$FAIL" == 0 ]]
