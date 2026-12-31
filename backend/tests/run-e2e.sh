#!/usr/bin/env bash
# Builds the in-memory API harness, starts it (once per scenario that needs different settings), runs the end-to-end scripts against it and stops it again.
# Needs only the .NET SDK, curl and python3 (no database, no NuGet packages).
#
#   e2e/e2e.py         the main instance: routing, authorisation, validation, password reset, CORS + origin gate
#   e2e/openapi_check.py  MIG-02: /openapi/v1.json (valid, refs resolve, roles, equals docs/api/v1.openapi.json; 404 with OpenApi__Enabled=false)
#   e2e/e2e_proxy.py   NEW-133 / NEW-135 / NEW-136: forwarded headers (by address, by secret), Cors flags
#   expect_refused     a bad ForwardedHeaders / Cors setting must stop the start-up with a message that says what is wrong
#   section 4          DEP-05: a missing or placeholder required setting stops a non-Development start; *_FILE secrets; no value is ever printed
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-5099}"
DLL=JobHot.Api.Harness/bin/Debug/net10.0/JobHot.Api.Harness.dll
SECRET="jobhot-e2e-$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')" # 32+ characters, different every run
PIDS=()
FAILS=0

dotnet build JobHot.Api.Harness -v q --nologo
TMP=$(mktemp -d)
trap 'for p in "${PIDS[@]:-}"; do kill "$p" 2>/dev/null || true; done; rm -rf "$TMP"' EXIT

wait_ready() { for _ in $(seq 1 60); do curl -fs "http://127.0.0.1:$1/health/live" >/dev/null 2>&1 && return 0; sleep 0.5; done; echo "harness on port $1 did not start; see /tmp/jobhot-harness-$2.log" >&2; return 1; }

# start NAME PORT [VAR=value ...]: a harness instance with 3 requests per rate-limit bucket (so a test can see which client address the API used).
start() {
  local name=$1 port=$2; shift 2
  env ASPNETCORE_URLS="http://127.0.0.1:$port" ASPNETCORE_ENVIRONMENT=Development Auth__RequireAdminTwoFactor=false \
    RateLimiting__AuthPermitsPerMinute=3 RateLimiting__ContactPermitsPerHour=3 RateLimiting__RatingPermitsPerHour=3 "$@" \
    dotnet "$DLL" >"/tmp/jobhot-harness-$name.log" 2>&1 &
  PIDS+=($!)
  wait_ready "$port" "$name"
}

# expect_refused "text the message must contain" [VAR=value ...]: Production start-up must fail, and say why.
expect_refused() {
  local want=$1; shift
  local out rc=0
  out=$(env ASPNETCORE_URLS="http://127.0.0.1:$((PORT + 90))" ASPNETCORE_ENVIRONMENT=Production "$@" timeout 20 dotnet "$DLL" 2>&1) || rc=$?
  if [[ $rc -ne 0 && $rc -ne 124 && "$out" == *"$want"* ]]; then echo "ok   start-up refused: $want   ($*)"
  else echo "FAIL start-up should have been refused with \"$want\" (exit $rc)   ($*)"; echo "$out" | head -5; FAILS=$((FAILS + 1)); fi
}

# expect_starts LABEL ENVIRONMENT [VAR=value ...]: the setting is valid, so the API must come up.
expect_starts() {
  local label=$1 env_name=$2; shift 2
  env ASPNETCORE_URLS="http://127.0.0.1:$((PORT + 91))" ASPNETCORE_ENVIRONMENT="$env_name" "$@" dotnet "$DLL" >/tmp/jobhot-harness-starts.log 2>&1 &
  local pid=$!
  if wait_ready $((PORT + 91)) starts 2>/dev/null; then echo "ok   start-up accepted: $label"; else echo "FAIL start-up should have been accepted: $label"; head -5 /tmp/jobhot-harness-starts.log; FAILS=$((FAILS + 1)); fi
  kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true
}


# expect_refused_all "needle1|needle2|..." [VAR=value ...]: one Production start-up must report EVERY listed problem (an operator fixes the whole file in one go).
expect_refused_all() {
  local wants=$1; shift
  local out rc=0 missing=""
  out=$(env ASPNETCORE_URLS="http://127.0.0.1:$((PORT + 90))" ASPNETCORE_ENVIRONMENT=Production "$@" timeout 20 dotnet "$DLL" 2>&1) || rc=$?
  local IFS='|'
  for w in $wants; do [[ "$out" == *"$w"* ]] || missing="$missing [$w]"; done
  unset IFS
  if [[ $rc -ne 0 && $rc -ne 124 && -z "$missing" ]]; then echo "ok   start-up refused with every problem listed (${wants%%|*} ...)"
  else echo "FAIL start-up should list every problem (exit $rc, missing:$missing)"; echo "$out" | head -8; FAILS=$((FAILS + 1)); fi
}

# expect_no_leak "needle" "secret-that-must-not-appear" [VAR=value ...]: the refusal is printed, but no configured value is repeated in it.
expect_no_leak() {
  local want=$1 forbidden=$2; shift 2
  local out rc=0
  out=$(env ASPNETCORE_URLS="http://127.0.0.1:$((PORT + 90))" ASPNETCORE_ENVIRONMENT=Production "$@" timeout 20 dotnet "$DLL" 2>&1) || rc=$?
  if [[ $rc -ne 0 && $rc -ne 124 && "$out" == *"$want"* && "$out" != *"$forbidden"* ]]; then echo "ok   refusal does not print the configured values"
  else echo "FAIL refusal missing, or it printed a secret (exit $rc)"; echo "$out" | head -5; FAILS=$((FAILS + 1)); fi
}

# expect_config PORT KEY LENGTH LABEL: the running harness has KEY set, with exactly LENGTH characters (never the value).
expect_config() {
  local got; got=$(curl -fs "http://127.0.0.1:$1/__test/config?key=$2" || true)
  if [[ "$got" == *'"set":true'* && "$got" == *"\"length\":$3}"* ]]; then echo "ok   $4"; else echo "FAIL $4 (got: $got)"; FAILS=$((FAILS + 1)); fi
}

# ---- 1. main instance
env ASPNETCORE_URLS="http://127.0.0.1:$PORT" ASPNETCORE_ENVIRONMENT=Development Auth__RequireAdminTwoFactor=false RateLimiting__AuthPermitsPerMinute=1000 Cors__AllowedOrigins__0=https://app.jobhot.test \
  RateLimiting__OtpPermitsPerHour=100000 RateLimiting__RegisterPermitsPerHour=100000 RateLimiting__SearchPermitsPerMinute=100000 RateLimiting__GeneralPermitsPerMinute=100000 \
  dotnet "$DLL" >/tmp/jobhot-harness.log 2>&1 &
PIDS+=($!)
wait_ready "$PORT" main
BASE="http://127.0.0.1:$PORT" python3 e2e/e2e.py
start openapi_off $((PORT + 15)) OpenApi__Enabled=false
BASE="http://127.0.0.1:$PORT" BASE_OFF="http://127.0.0.1:$((PORT + 15))" SNAPSHOT=../../docs/api/v1.openapi.json python3 e2e/openapi_check.py

# NEW-99: forged tokens, malformed JSON on every route, unconfigured origins. Its own instance: hundreds of requests must not be rate limited.
start malformed $((PORT + 16)) RateLimiting__AuthPermitsPerMinute=100000 RateLimiting__ContactPermitsPerHour=100000 RateLimiting__RatingPermitsPerHour=100000 \
  RateLimiting__OtpPermitsPerHour=100000 RateLimiting__RegisterPermitsPerHour=100000 RateLimiting__SearchPermitsPerMinute=100000 RateLimiting__GeneralPermitsPerMinute=100000 \
  RateLimiting__CandidateMailPermitsPerHour=100000 RateLimiting__ClientErrorPermitsPerHour=100000
BASE="http://127.0.0.1:$((PORT + 16))" python3 e2e/e2e_malformed.py

# ---- 2. scenario instances
SECRET_ARGS=(ForwardedHeaders__Enabled=true "ForwardedHeaders__OriginSecret=$SECRET")
start off $((PORT + 1))
start secret $((PORT + 2)) "${SECRET_ARGS[@]}"
start secret_edge $((PORT + 3)) "${SECRET_ARGS[@]}"
start secret_edge2 $((PORT + 4)) "${SECRET_ARGS[@]}"
start require $((PORT + 5)) "${SECRET_ARGS[@]}" ForwardedHeaders__RequireOriginSecret=true
start net_untrusted $((PORT + 6)) ForwardedHeaders__Enabled=true ForwardedHeaders__KnownNetworks__0=10.0.0.0/8
start net_trusted $((PORT + 7)) ForwardedHeaders__Enabled=true ForwardedHeaders__KnownNetworks__0=127.0.0.0/8
start proxy_trusted $((PORT + 8)) ForwardedHeaders__Enabled=true ForwardedHeaders__KnownProxies__0=127.0.0.1
start proxy_untrusted $((PORT + 9)) ForwardedHeaders__Enabled=true ForwardedHeaders__KnownProxies__0=10.1.2.3
start limit1 $((PORT + 10)) ForwardedHeaders__Enabled=true ForwardedHeaders__KnownNetworks__0=127.0.0.0/8 ForwardedHeaders__ForwardLimit=1
start limit2 $((PORT + 11)) ForwardedHeaders__Enabled=true ForwardedHeaders__KnownNetworks__0=127.0.0.0/8 ForwardedHeaders__KnownNetworks__1=192.0.2.0/24 ForwardedHeaders__ForwardLimit=2
start creds $((PORT + 12)) Cors__AllowedOrigins__0=https://app.jobhot.test Cors__AllowedOrigins__1=https://admin.jobhot.test Cors__AllowCredentials=true
start open $((PORT + 13)) Cors__AllowedOrigins__0=https://app.jobhot.test Cors__RejectUnlistedOrigins=false

SECRET="$SECRET" PORT_OFF=$((PORT + 1)) PORT_SECRET=$((PORT + 2)) PORT_SECRET_EDGE=$((PORT + 3)) PORT_SECRET_EDGE2=$((PORT + 4)) PORT_REQUIRE=$((PORT + 5)) \
  PORT_NET_UNTRUSTED=$((PORT + 6)) PORT_NET_TRUSTED=$((PORT + 7)) PORT_PROXY_TRUSTED=$((PORT + 8)) PORT_PROXY_UNTRUSTED=$((PORT + 9)) \
  PORT_LIMIT1=$((PORT + 10)) PORT_LIMIT2=$((PORT + 11)) PORT_CREDS=$((PORT + 12)) PORT_OPEN=$((PORT + 13)) python3 e2e/e2e_proxy.py

# ---- 3. a bad setting stops the start-up (outside Development), a good one does not
echo
expect_starts "https origin in Production" Production Cors__AllowedOrigins__0=https://app.jobhot.test
expect_starts "http://localhost origin in Development" Development Cors__AllowedOrigins__0=http://localhost:5173
expect_starts "secret mode in Production" Production "${SECRET_ARGS[@]}" ForwardedHeaders__RequireOriginSecret=true
expect_refused "contains \`*\`" Cors__AllowedOrigins__0='*'
expect_refused "contains \`*\`" Cors__AllowedOrigins__0='https://*.jobhot.test'
expect_refused "must use https" Cors__AllowedOrigins__0=http://app.jobhot.test
expect_refused "no path, query, fragment" Cors__AllowedOrigins__0=https://app.jobhot.test/
expect_refused "no path, query, fragment" Cors__AllowedOrigins__0=https://app.jobhot.test/app
expect_refused "default port" Cors__AllowedOrigins__0=https://app.jobhot.test:443
expect_refused "not an absolute URL" Cors__AllowedOrigins__0=app.jobhot.test
expect_refused "AllowedOrigins is empty" Cors__AllowCredentials=true
expect_refused "is too short" ForwardedHeaders__Enabled=true ForwardedHeaders__OriginSecret=short
expect_refused "RequireOriginSecret is true but" ForwardedHeaders__Enabled=true ForwardedHeaders__RequireOriginSecret=true
expect_refused "not a network in CIDR form" ForwardedHeaders__Enabled=true ForwardedHeaders__KnownNetworks__0=10.0.0.0
expect_refused "not an IP address" ForwardedHeaders__Enabled=true ForwardedHeaders__KnownProxies__0=proxy.local
expect_refused "alternatives" "${SECRET_ARGS[@]}" ForwardedHeaders__KnownNetworks__0=10.0.0.0/8
expect_refused "would do nothing" "ForwardedHeaders__OriginSecret=$SECRET"
expect_refused "ForwardLimit must be between" ForwardedHeaders__Enabled=true ForwardedHeaders__ForwardLimit=0

# ---- 4. start-up configuration (DEP-05)
echo
DBPASS="Zq8-$(head -c 15 /dev/urandom | base64 | tr -d '/+=\n')"
HASHKEY=$(head -c 32 /dev/urandom | base64)
SHORTKEY=$(head -c 16 /dev/urandom | base64)
FILLERKEY=$(printf 'A%.0s' $(seq 1 44))
printf '%s\n' "$HASHKEY" >"$TMP/hashkey"                                  # a trailing newline, as `echo secret > file` leaves
printf 'Server=db;Database=jobhot;User ID=jobhot_app;Password=%s\n' "$DBPASS" >"$TMP/conn"
printf 'CHANGE_ME\n' >"$TMP/placeholder"
VALID=(Harness__EnforceStartupConfig=true
  "ConnectionStrings__JobHot=Server=db;Port=3306;Database=jobhot;User ID=jobhot_app;Password=$DBPASS"
  "Security__HashKey=$HASHKEY" "DataProtection__KeysPath=$TMP/keys"
  Email__Smtp__Host=smtp.mailgun.org Email__Smtp__FromAddress=no-reply@jobhot.vn Email__Smtp__SiteUrl=https://jobhot.vn)

expect_starts "every required value present (Production)" Production "${VALID[@]}"
expect_starts "the staging stack's values (Staging, mail sink 'mailpit' on 1025 without TLS, dummy mail login; DEP-15)" Staging "${VALID[@]}" \
  Email__Smtp__Host=mailpit Email__Smtp__Port=1025 Email__Smtp__EnableSsl=false Email__Smtp__User=staging-mail "Email__Smtp__Password=$DBPASS" \
  Email__Smtp__FromAddress=no-reply@staging.jobhot.vn Email__Smtp__SiteUrl=https://staging.jobhot.vn
expect_starts "Development runs on defaults, nothing required" Development Harness__EnforceStartupConfig=true
expect_starts "a *_FILE variable that is not a configuration path (MARIADB_PASSWORD_FILE) is ignored" Production "${VALID[@]}" MARIADB_PASSWORD_FILE=/nonexistent
expect_starts "strong password with punctuation, even < > \$ ( {" Production "${VALID[@]}" "ConnectionStrings__JobHot=Server=db;Database=jobhot;User ID=jobhot_app;Password='a<b>\$(c{{d'"

expect_refused "ConnectionStrings:JobHot (environment variable ConnectionStrings__JobHot) is not set" "${VALID[@]}" ConnectionStrings__JobHot=
expect_refused "still has a placeholder as its password" "${VALID[@]}" "ConnectionStrings__JobHot=Server=db;Database=jobhot;User ID=jobhot_app;Password=CHANGE_ME"
expect_refused "still has a placeholder as its password" "${VALID[@]}" "ConnectionStrings__JobHot=Server=db;Database=jobhot;User ID=jobhot_app;Password=<its password>"
expect_refused "still has a placeholder as its password" "${VALID[@]}" 'ConnectionStrings__JobHot=Server=db;Database=jobhot;User ID=jobhot_app;Password=${DB_PASSWORD}'
expect_refused "still has a placeholder as its password" "${VALID[@]}" "ConnectionStrings__JobHot=Server=db;Database=jobhot;User ID=jobhot_app;Password=password"
expect_refused "has no password" "${VALID[@]}" "ConnectionStrings__JobHot=Server=db;Database=jobhot;User ID=jobhot_app"
expect_refused "not a valid connection string" "${VALID[@]}" "ConnectionStrings__JobHot=this is not a connection string"
expect_refused "no server name, or a placeholder" "${VALID[@]}" "ConnectionStrings__JobHot=Server=<db host>;Database=jobhot;User ID=jobhot_app;Password=$DBPASS"
expect_refused "Security:HashKey (environment variable Security__HashKey) is not set" "${VALID[@]}" Security__HashKey=
expect_refused "is not base64 text" "${VALID[@]}" Security__HashKey=CHANGE_ME
expect_refused "is not base64 text" "${VALID[@]}" "Security__HashKey=<generate with openssl rand -base64 32>"
expect_refused "decodes to 16 bytes" "${VALID[@]}" "Security__HashKey=$SHORTKEY"
expect_refused "does not look random" "${VALID[@]}" "Security__HashKey=$FILLERKEY"
expect_refused "DataProtection:KeysPath (environment variable DataProtection__KeysPath) is not set" "${VALID[@]}" DataProtection__KeysPath=
expect_refused "cannot create or write to" "${VALID[@]}" DataProtection__KeysPath=/proc/jobhot-keys
expect_refused "Email:Smtp:Host (Email__Smtp__Host) is not set" "${VALID[@]}" Email__Smtp__Host=
expect_refused "reserved documentation name" "${VALID[@]}" Email__Smtp__Host=smtp.example.com
expect_refused "Email:Smtp:FromAddress (Email__Smtp__FromAddress) is not set to an e-mail address" "${VALID[@]}" Email__Smtp__FromAddress=
expect_refused "FromAddress (Email__Smtp__FromAddress) is a placeholder" "${VALID[@]}" Email__Smtp__FromAddress=no-reply@jobhot.example
expect_refused "Email:Smtp:SiteUrl (Email__Smtp__SiteUrl) is not set" "${VALID[@]}" Email__Smtp__SiteUrl=
expect_refused "must be an absolute https URL" "${VALID[@]}" Email__Smtp__SiteUrl=http://jobhot.vn
expect_refused "SiteUrl (Email__Smtp__SiteUrl) is a placeholder" "${VALID[@]}" Email__Smtp__SiteUrl=https://jobhot.example
expect_refused "Email:Smtp:User is set but" "${VALID[@]}" Email__Smtp__User=mailer
expect_refused "Password (Email__Smtp__Password) is still a placeholder" "${VALID[@]}" Email__Smtp__User=mailer Email__Smtp__Password=CHANGE_ME
expect_refused_all "ConnectionStrings:JobHot|Security:HashKey|DataProtection:KeysPath|Email:Smtp:Host|Email:Smtp:FromAddress|Email:Smtp:SiteUrl|docs/configuration.md" Harness__EnforceStartupConfig=true
expect_no_leak "decodes to 16 bytes" "$DBPASS" "${VALID[@]}" "Security__HashKey=$SHORTKEY"
expect_no_leak "decodes to 16 bytes" "$SHORTKEY" "${VALID[@]}" "Security__HashKey=$SHORTKEY"

# Docker / Compose secrets: the value comes from a file, never from the environment
start fsecrets $((PORT + 14)) ASPNETCORE_ENVIRONMENT=Production Auth__RequireAdminTwoFactor=true "${VALID[@]}" Security__HashKey= ConnectionStrings__JobHot= \
  "Security__HashKey_FILE=$TMP/hashkey" "ConnectionStrings__JobHot_FILE=$TMP/conn"
expect_config $((PORT + 14)) Security:HashKey ${#HASHKEY} "Security__HashKey_FILE is read and its trailing newline dropped (${#HASHKEY} characters)"
expect_config $((PORT + 14)) ConnectionStrings:JobHot $((${#DBPASS} + 54)) "ConnectionStrings__JobHot_FILE is read"
expect_refused "Both Security__HashKey and Security__HashKey_FILE are set" "${VALID[@]}" "Security__HashKey_FILE=$TMP/hashkey"
expect_refused "Security__HashKey_FILE points to" "${VALID[@]}" Security__HashKey= "Security__HashKey_FILE=$TMP/does-not-exist"
expect_refused "is not base64 text" "${VALID[@]}" Security__HashKey= "Security__HashKey_FILE=$TMP/placeholder"

# ---- NEW-128: the operator commands (each run is a fresh in-memory store holding one administrator, admin@jobhot.test)
echo
expect_cli() { # expect_cli EXIT "text the output must contain" ARGS...
  local want_rc=$1 want=$2; shift 2
  local out rc=0
  out=$(env ASPNETCORE_URLS="http://127.0.0.1:$((PORT + 92))" ASPNETCORE_ENVIRONMENT=Development timeout 30 dotnet "$DLL" "$@" 2>&1) || rc=$?
  if [[ $rc -eq $want_rc && "$out" == *"$want"* ]]; then echo "ok   $* -> $want_rc"
  else echo "FAIL $* should exit $want_rc with \"$want\" (got $rc)"; echo "$out" | grep -v "^Password (" | head -5; FAILS=$((FAILS + 1)); fi
}
expect_cli 0 "Password (shown once, stored nowhere else): " admin create new@jobhot.test
expect_cli 1 "auth.email_taken" admin create --email admin@jobhot.test
expect_cli 0 "Earlier sessions have ended" admin reset-password admin@jobhot.test
expect_cli 1 "admin.last_active_admin" admin suspend admin@jobhot.test
expect_cli 1 "admin.account_not_found" admin suspend nobody@jobhot.test
expect_cli 1 "admin.not_an_admin" admin reset-password seeker@jobhot.test
expect_cli 2 "Usage:" admin delete admin@jobhot.test
expect_cli 2 "An e-mail address is required" admin suspend

# ---- FEAT-20: billing with a fake Stripe (its own instance, so the main one keeps billing off)
echo
start billing $((PORT + 18)) Billing__WebhookSecret="whsec_$SECRET" RateLimiting__AuthPermitsPerMinute=100
BASE="http://127.0.0.1:$((PORT + 18))" WEBHOOK_SECRET="whsec_$SECRET" python3 e2e/billing_e2e.py || FAILS=$((FAILS + 1))

# FEAT-18: sign-in settings that must stop a Production start
expect_refused "needs both ClientId and ClientSecret" "${VALID[@]}" Auth__External__Google__ClientId=abc.apps.googleusercontent.com
expect_refused "endpoints cannot be overridden" "${VALID[@]}" Auth__External__Google__TokenEndpoint=http://127.0.0.1:1/token
expect_refused "RequireAdminTwoFactor cannot be false" "${VALID[@]}" Auth__RequireAdminTwoFactor=false

# ---- FEAT-18 / FEAT-13 / NEW-128 (its own instance: admin two-step sign-in on, Google pointed at the script's stand-in)
echo
start signin $((PORT + 21)) Auth__RequireAdminTwoFactor=true Email__Smtp__SiteUrl=https://jobhot.test/ RateLimiting__AuthPermitsPerMinute=10000 \
  Auth__External__Google__ClientId=client-123.apps.example Auth__External__Google__ClientSecret=google-test-secret \
  Auth__External__Google__TokenEndpoint="http://127.0.0.1:$((PORT + 22))/token" \
  Auth__External__Facebook__ClientId=fb-1 Auth__External__Facebook__ClientSecret=fb-test-secret Auth__External__Zalo__ClientId=zl-1 Auth__External__Zalo__ClientSecret=zl-test-secret \
  Auth__External__Facebook__TokenEndpoint="http://127.0.0.1:$((PORT + 22))/facebook/token" Auth__External__Facebook__ProfileEndpoint="http://127.0.0.1:$((PORT + 22))/facebook/me" \
  Auth__External__Zalo__TokenEndpoint="http://127.0.0.1:$((PORT + 22))/zalo/token" Auth__External__Zalo__ProfileEndpoint="http://127.0.0.1:$((PORT + 22))/zalo/me"
BASE="http://127.0.0.1:$((PORT + 21))" BASE_OFF="http://127.0.0.1:$PORT" GOOGLE_PORT=$((PORT + 22)) python3 e2e/signin_e2e.py || FAILS=$((FAILS + 1))

# ---- BUG-37: error replies are Vietnamese (its own instance, with a sign-in limit low enough to reach)
echo
start errlang $((PORT + 27)) RateLimiting__AuthPermitsPerMinute=3 RateLimiting__ContactPermitsPerHour=100
BASE="http://127.0.0.1:$((PORT + 27))" python3 e2e/error_language_e2e.py || FAILS=$((FAILS + 1))

# ---- NEW-111: oversized and hostile names get the JSON envelope, never a 500 (its own instance, with room for many sign-ups)
echo
start names $((PORT + 94)) RateLimiting__AuthPermitsPerMinute=1000 RateLimiting__RegisterPermitsPerHour=1000 RateLimiting__ContactPermitsPerHour=1000
BASE="http://127.0.0.1:$((PORT + 94))" python3 e2e/names_e2e.py || FAILS=$((FAILS + 1))

# ---- NEW-132: the golden contract suite (its own harness instance)
echo
PORT=$((PORT + 17)) bash ../../scripts/golden-contract.sh || FAILS=$((FAILS + 1))

# ---- 5. TS-08: the front end's response schemas against a fresh instance (needs `npm ci` in the repository root)
echo
if [[ -x ../../node_modules/.bin/vitest ]]; then
  start contract $((PORT + 16)) RateLimiting__AuthPermitsPerMinute=1000
  (cd ../.. && JOBHOT_CONTRACT_URL="http://127.0.0.1:$((PORT + 16))" node_modules/.bin/vitest run scripts/schema-contract.test.ts) || FAILS=$((FAILS + 1))
elif [[ -n "${CI:-}" ]]; then
  echo "FAIL response schema contract not run: npm ci first"; FAILS=$((FAILS + 1))
else
  echo "skip response schema contract (npm ci not run)"
fi

if [[ $FAILS -ne 0 ]]; then echo "$FAILS start-up check(s) failed"; exit 1; fi
echo "all start-up checks passed"
