#!/usr/bin/env python3
"""Probe the LOCAL PHP API (index.php?action=...) with real requests. Prints UTF-8-safe output (never pipe Vietnamese through `cut -c`).

  python3 scripts/probe_api.py get-jobs
  python3 scripts/probe_api.py login --json '{"email":"a@email.com","password":"x"}'
  python3 scripts/probe_api.py admin-delete-user --json '{"id":4}' --as admin     # forged token: works because of SEC-01
  python3 scripts/probe_api.py get-job --qs '&id=1.5'

Refuses any base URL that is not localhost/127.0.0.1 — the forged-token mode must never be aimed at a real deployment.
In your own scripts:  from probe_api import call, forge   ->  call('get-jobs', qs='&keyword=dao')  -> (status, body, headers, seconds)
Destructive actions change the scratch DB: run `bash scripts/reset-db.sh` afterwards.
"""
import argparse, base64, json, sys, time, urllib.error, urllib.parse, urllib.request

BASE = "http://127.0.0.1:8081/index.php"
ROLE_IDS = {"admin": 1, "user": 2, "employer": 4}   # ids from the repaired seed

def _b64(d: bytes) -> str:
    return base64.b64encode(d).decode().rstrip("=")

def forge(user_id: int, role: str, email: str = "forged@example.test") -> str:
    """Unsigned token. The PHP build accepts it (SEC-01); the .NET build must reject it — write that as a test there."""
    head = _b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = _b64(json.dumps({"id": user_id, "role": role, "email": email, "exp": int(time.time()) + 3600}).encode())
    return f"{head}.{body}.x"

def call(action, body=None, token=None, method=None, qs="", raw=None, headers=None, timeout=20, base=BASE):
    host = urllib.parse.urlparse(base).hostname
    if host not in ("127.0.0.1", "localhost"):
        raise SystemExit(f"refusing to probe non-local host {host!r}")
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    h = {"Content-Type": "application/json", **(headers or {})}
    if token:
        h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(f"{base}?action={action}{qs}", data=data, headers=h,
                                 method=method or ("POST" if data is not None else "GET"))
    t0 = time.time()
    try:
        r = urllib.request.urlopen(req, timeout=timeout); code, payload, hd = r.status, r.read(), dict(r.headers)
    except urllib.error.HTTPError as e:
        code, payload, hd = e.code, e.read(), dict(e.headers)
    return code, payload.decode("utf-8", "replace"), hd, round(time.time() - t0, 3)

if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action"); ap.add_argument("--json"); ap.add_argument("--qs", default="")
    ap.add_argument("--as", dest="role", choices=sorted(ROLE_IDS)); ap.add_argument("--max", type=int, default=400)
    a = ap.parse_args()
    tok = forge(ROLE_IDS[a.role], a.role) if a.role else None
    code, text, _, secs = call(a.action, json.loads(a.json) if a.json else None, tok, qs=a.qs)
    sys.stdout.reconfigure(encoding="utf-8")
    print(f"{code}  {secs}s  {text[:a.max]}")
