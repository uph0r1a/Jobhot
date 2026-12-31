#!/usr/bin/env bash
# Tests scripts/smoke-deploy.sh (DEP-14) against a tiny local HTTP server that behaves like a good site, then like broken ones.
# Proves the script's own logic and the response shapes it expects (LoginResponse.AccessToken, PagedDto.Items); it does not prove a real deployment.
set -uo pipefail
cd "$(dirname "$0")/.."
command -v python3 >/dev/null || { echo "python3 needed"; exit 1; }
W="$(mktemp -d)"; trap 'kill $SRV 2>/dev/null; rm -rf "$W"' EXIT
cat > "$W/srv.py" <<'PY'
import json, os, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
MODES = os.environ.get("MODE", "good").split(","); MODE = MODES[0]; REGISTERED = set()
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body, ctype="application/json", extra=()):
        data = body.encode(); self.send_response(code)
        self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(data)))
        for k, v in extra: self.send_header(k, v)
        self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        hdr = [] if MODE == "noheaders" else [("X-Content-Type-Options", "nosniff"), ("Content-Security-Policy", "default-src 'self'")]
        if self.path == "/jobs" and MODE == "nodeep": return self.send(404, "not found", "text/html", hdr)
        if self.path in ("/", "/jobs"): return self.send(200, '<div id="root"></div>' if MODE != "noroot" else "<h1>502</h1>", "text/html", hdr)
        bot = "facebookexternalhit" in self.headers.get("User-Agent", "")
        if self.path == "/jobs/1":
            return self.send(200, '<script type="application/ld+json">{}</script>' if bot and MODE != "nobot" else '<div id="root"></div>', "text/html", hdr)
        if self.path == "/jobs/2": return self.send(410 if bot else 200, "closed", "text/html", hdr)
        if self.path == "/api/v1/jobs" and MODE in ("job", "nobot"): return self.send(200, json.dumps({"items": [{"id": 1}]}))
        if self.path == "/api/v1/jobs": return self.send(200, json.dumps({"items": [], "page": 1, "pageSize": 20, "total": 0}) if MODE != "badjobs" else '{"oops":1}')
        if self.path == "/api/v1/me/recommended-jobs":
            return self.send(200 if self.headers.get("Authorization") == "Bearer T" and MODE != "norec" else 401, "[]")
        self.send(404, "{}")
    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0)); body = json.loads(self.rfile.read(n) or b"{}")
        if self.path == "/api/v1/auth/register":
            if "noregister" in MODES: return self.send(400, "{}")
            REGISTERED.add(body.get("email")); return self.send(201, '{"role":"user"}')
        if self.path == "/api/v1/auth/login" and body.get("password") == "good-pass" and (MODE != "empty" or body.get("email") in REGISTERED):
            return self.send(200, json.dumps({"accessToken": "T", "tokenType": "Bearer", "expiresIn": 1, "user": {}}))
        self.send(401, "{}")
HTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
PY
PASS=0; FAIL=0
run() { # name expected-exit mode [env...]
  local name="$1" want="$2" mode="$3"; shift 3
  MODE="$mode" python3 "$W/srv.py" 18765 & SRV=$!; sleep 0.7
  out="$(env SMOKE_URL=http://127.0.0.1:18765 SMOKE_RETRIES=0 "$@" bash scripts/smoke-deploy.sh 2>&1)"; st=$?
  kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
  if [[ ($want == 0 && $st == 0) || ($want != 0 && $st != 0) ]]; then PASS=$((PASS+1)); echo "ok   $name"; else FAIL=$((FAIL+1)); echo "FAIL $name (exit $st)"; echo "$out" | sed 's/^/     /'; fi
}
run "a healthy site passes (login skipped)" 0 good
run "a healthy site passes with the staging login" 0 good SMOKE_EMAIL=s@staging.invalid SMOKE_PASSWORD=good-pass
run "bots get the server page of a live job and 410 for a closed one" 0 job SMOKE_CLOSED_JOB_ID=2
run "a bot that gets the app for a live job fails" 1 nobot
run "a closed job that is not 410 fails" 1 job SMOKE_CLOSED_JOB_ID=1
run "a wrong smoke password fails" 1 good SMOKE_EMAIL=s@staging.invalid SMOKE_PASSWORD=wrong
run "an error page instead of the shell fails" 1 noroot
run "missing security headers fail" 1 noheaders
run "an API answer without a job list fails" 1 badjobs
run "recommended-jobs failing after login fails" 1 norec SMOKE_EMAIL=s@staging.invalid SMOKE_PASSWORD=good-pass
run "a deep link that is not the shell fails" 1 nodeep
run "a missing smoke account is created when SMOKE_CREATE=1, then signs in" 0 empty SMOKE_EMAIL=s@staging.invalid SMOKE_PASSWORD=good-pass SMOKE_CREATE=1
run "a missing smoke account is a failure without SMOKE_CREATE" 1 empty SMOKE_EMAIL=s@staging.invalid SMOKE_PASSWORD=good-pass
run "SMOKE_CREATE never creates an account for a real-looking address" 1 empty SMOKE_EMAIL=someone@gmail.com SMOKE_PASSWORD=good-pass SMOKE_CREATE=1
run "a refused sign-up is a failure" 1 empty,noregister SMOKE_EMAIL=s@staging.invalid SMOKE_PASSWORD=good-pass SMOKE_CREATE=1
out="$(env -u SMOKE_URL bash scripts/smoke-deploy.sh 2>&1)"; st=$?
[[ $st != 0 && "$out" == *"SMOKE_URL is not set"* ]] && { PASS=$((PASS+1)); echo "ok   no SMOKE_URL is refused"; } || { FAIL=$((FAIL+1)); echo "FAIL no SMOKE_URL"; }
echo; echo "$PASS passed, $FAIL failed"; [[ "$FAIL" == 0 ]]
