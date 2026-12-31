#!/usr/bin/env bash
# DEP-14: the scripted smoke test after a deploy. Checks the PUBLIC address (the proxy hides /health/*), so it proves the whole path: proxy -> web -> API -> database.
#   1. /                 answers with the app shell (an HTML page with the root element)
#   2. /api/v1/jobs      answers with JSON that has a job list shape
#   2b. deep link         /jobs answers with the app shell too (the SPA fallback; a refresh on a client-side route must not 404)
#   2c. bots             (FEAT-35) a link-preview bot gets the server page for a live job (with its structured data) and 404 for an unknown one; a browser
#                        gets the app. The live-job part is skipped while no job is open. SMOKE_CLOSED_JOB_ID=<id> also checks that a closed job is 410.
#   3. security headers  the shell carries X-Content-Type-Options and a Content-Security-Policy
#   4. login             (only when SMOKE_EMAIL and SMOKE_PASSWORD are set) a STAGING-ONLY account signs in, then GET /api/v1/me/recommended-jobs answers 200.
#                        SMOKE_CREATE=1 seeds that account through the public sign-up when the first sign-in is refused (only for an address ending in
#                        .invalid, .test or .localhost, so it can never create or probe a real person's account; deploy/ops.sh passes it on staging only).
#   (GET /health/ready is not public: deploy/ops.sh checks it inside the API container before this script runs.)
#   5. legal pages       (only when SMOKE_BROWSER=1) /privacy and /terms render in a headless browser and do not show "[chưa được cấu hình]"
#                        (scripts/smoke-legal.ts; needs Node 22.18 or newer and playwright with its Chromium)
# Usage:   SMOKE_URL=https://staging.example bash scripts/smoke-deploy.sh
# Exit 0 = every enabled check passed; 1 = the first failure (named on stderr). deploy/ops.sh runs it with SMOKE_FULL=1 and rolls back on failure.
# Never put a real person's credentials in SMOKE_EMAIL: create a dedicated staging account (docs/runbook-release.md).
set -uo pipefail
BASE="${SMOKE_URL:-}"
[[ -n "$BASE" ]] || { echo "smoke: SMOKE_URL is not set" >&2; exit 1; }
BASE="${BASE%/}"
RETRY=(--max-time 15 --retry "${SMOKE_RETRIES:-8}" --retry-delay 4 --retry-all-errors)
fail() { echo "smoke FAILED: $*" >&2; exit 1; }
pass() { echo "smoke ok: $*"; }

shell="$(curl -fsS -D - "${RETRY[@]}" "$BASE/" 2>/dev/null)" || fail "GET / did not answer"
grep -qi 'id="root"' <<<"$shell" || fail "GET / did not return the app shell (no root element)"
pass "/ returns the app shell"

curl -fsS "${RETRY[@]}" "$BASE/jobs" 2>/dev/null | grep -qi 'id="root"' || fail "GET /jobs (a client-side route) did not return the app shell: the SPA fallback is broken"
pass "a deep link (/jobs) returns the app shell"

grep -qi '^x-content-type-options: *nosniff' <<<"$shell" || fail "the shell lacks X-Content-Type-Options: nosniff"
grep -qiE '^content-security-policy(-report-only)?:' <<<"$shell" || fail "the shell lacks a Content-Security-Policy header"
pass "security headers present"

jobs="$(curl -fsS "${RETRY[@]}" -H 'Accept: application/json' "$BASE/api/v1/jobs")" || fail "GET /api/v1/jobs did not answer"
if command -v python3 >/dev/null; then
  python3 -c 'import json,sys; d=json.load(sys.stdin); assert isinstance(d,list) or (isinstance(d,dict) and isinstance(d.get("items"),list))' <<<"$jobs" 2>/dev/null || fail "/api/v1/jobs did not return a job list"
else
  grep -q '[\[{]' <<<"$jobs" || fail "/api/v1/jobs did not return JSON"
fi
pass "/api/v1/jobs returns a job list"

BOT='facebookexternalhit/1.1'
status_for_bot() { curl -sS "${RETRY[@]}" -o /dev/null -w '%{http_code}' -A "$BOT" "$BASE$1"; }
[[ "$(status_for_bot /jobs/2147483647)" == 404 ]] || fail "a bot asking for an unknown job did not get 404: bot routing (FEAT-35) is not in place"
job_id="$(python3 -c 'import json,sys; d=json.load(sys.stdin); items=d if isinstance(d,list) else d.get("items",[]); print(items[0]["id"] if items else "")' <<<"$jobs" 2>/dev/null)"
if [[ -n "$job_id" ]]; then
  curl -fsS "${RETRY[@]}" -A "$BOT" "$BASE/jobs/$job_id" | grep -q 'application/ld+json' || fail "a bot did not get the server page for job $job_id"
  if curl -fsS "${RETRY[@]}" -A 'Mozilla/5.0' "$BASE/jobs/$job_id" | grep -q 'application/ld+json'; then fail "a browser got the bot page for job $job_id"; fi
  pass "job $job_id: bots get the server page, browsers the app"
else
  echo "smoke skipped: live job page (no open job)"
fi
if [[ -n "${SMOKE_CLOSED_JOB_ID:-}" ]]; then
  [[ "$(status_for_bot "/jobs/$SMOKE_CLOSED_JOB_ID")" == 410 ]] || fail "the closed job $SMOKE_CLOSED_JOB_ID did not answer a bot with 410"
  pass "a closed job answers a bot with 410"
fi

if [[ -n "${SMOKE_EMAIL:-}" && -n "${SMOKE_PASSWORD:-}" ]]; then
  body="$(python3 -c 'import json,os; print(json.dumps({"email":os.environ["SMOKE_EMAIL"],"password":os.environ["SMOKE_PASSWORD"]}))')" || fail "cannot build the login body (python3 is needed)"
  login_body() { curl -sS "${RETRY[@]}" -o "$LOGIN_OUT" -w '%{http_code}' -H 'Content-Type: application/json' -d "$body" "$BASE/api/v1/auth/login"; }
  LOGIN_OUT="$(mktemp)"; trap 'rm -f "$LOGIN_OUT"' EXIT
  code="$(login_body)"
  if [[ "$code" == "401" && "${SMOKE_CREATE:-}" == "1" ]]; then
    [[ "$SMOKE_EMAIL" =~ \.(invalid|test|localhost)$ ]] || fail "SMOKE_CREATE=1 only creates an account whose address ends in .invalid, .test or .localhost (got a real-looking address)"
    reg="$(python3 -c 'import json,os; print(json.dumps({"fullName":"Smoke Test","email":os.environ["SMOKE_EMAIL"],"password":os.environ["SMOKE_PASSWORD"],"role":"user","acceptTerms":True}))')"
    rc="$(curl -sS "${RETRY[@]}" -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d "$reg" "$BASE/api/v1/auth/register")"
    [[ "$rc" == 2* ]] || fail "the smoke account does not exist and creating it was refused (HTTP $rc)"
    pass "the staging smoke account was created"
    code="$(login_body)"
  fi
  [[ "$code" == 2* ]] || fail "login of the smoke account failed (HTTP $code; does the staging account exist? SMOKE_CREATE=1 creates it)"
  login="$(cat "$LOGIN_OUT")"
  token="$(python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("accessToken") or (d.get("data") or {}).get("accessToken") or "")' <<<"$login")"
  [[ -n "$token" ]] || fail "login answered but returned no access token"
  curl -fsS -o /dev/null "${RETRY[@]}" -H "Authorization: Bearer $token" "$BASE/api/v1/me/recommended-jobs" || fail "GET /api/v1/me/recommended-jobs failed after login"
  pass "login and /me/recommended-jobs"
else
  echo "smoke skipped: login (SMOKE_EMAIL / SMOKE_PASSWORD not set)"
fi

if [[ "${SMOKE_BROWSER:-}" == "1" ]]; then
  command -v node >/dev/null || fail "SMOKE_BROWSER=1 needs node (22.18 or newer) with playwright"
  SMOKE_BASE="$BASE" node "$(dirname "$0")/smoke-legal.ts" || fail "the legal pages did not render correctly in the browser"
  pass "/privacy and /terms render with the operator details"
else
  echo "smoke skipped: browser check (SMOKE_BROWSER=1 to enable)"
fi
echo "smoke: all enabled checks passed for $BASE"
