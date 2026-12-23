#!/usr/bin/env python3
"""MIG-02: the OpenAPI description of /api/v1 served by the harness.

BASE      the main instance (Development: the document is on by default)
BASE_OFF  an instance started with OpenApi__Enabled=false (the document must be a 404)
SNAPSHOT  docs/api/v1.openapi.json; UPDATE_OPENAPI=1 rewrites it instead of comparing
"""
import json, os, re, sys, urllib.error, urllib.request

BASE = os.environ["BASE"].rstrip("/")
BASE_OFF = os.environ.get("BASE_OFF", "").rstrip("/")
SNAPSHOT = os.environ["SNAPSHOT"]
fails = 0


def check(ok, label, extra=""):
    global fails
    print(("ok   " if ok else "FAIL ") + label + (("  " + extra) if extra and not ok else ""))
    if not ok:
        fails += 1


def get(url):
    try:
        with urllib.request.urlopen(url) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()


status, headers, body = get(BASE + "/openapi/v1.json")
check(status == 200, "GET /openapi/v1.json is 200 in Development", str(status))
check("json" in headers.get("Content-Type", ""), "served as JSON")
check("no-store" in headers.get("Cache-Control", ""), "not cached")
doc = json.loads(body)
text = json.dumps(doc, indent=2, ensure_ascii=False) + "\n"

check(doc.get("openapi") == "3.0.3", "OpenAPI 3.0.3")
check(set(doc["components"]["securitySchemes"]) == {"bearer", "sessionCookie"}, "both security schemes are declared")

ops = [(p, m, o) for p, item in doc["paths"].items() for m, o in item.items() if m in ("get", "post", "put", "patch", "delete")]
check(len(ops) >= 50, f"{len(ops)} operations described", str(len(ops)))
check(all(p.startswith("/api/v1/") for p, _, _ in ops), "only /api/v1 is described (the legacy ?action= adapter has docs/api/legacy-php.openapi.json)")

ids = [o["operationId"] for _, _, o in ops]
check(len(ids) == len(set(ids)), "operationIds are unique")

refs = set()
def walk(n):
    if isinstance(n, dict):
        for k, v in n.items():
            if k == "$ref":
                refs.add(v)
            walk(v)
    elif isinstance(n, list):
        for v in n:
            walk(v)
walk(doc)
missing = [r for r in refs if r.split("/")[-1] not in doc["components"]["schemas"]]
check(refs and not missing, f"{len(refs)} schema references all resolve", str(missing[:3]))

bad = []
for p, m, o in ops:
    declared = {x["name"] for x in o.get("parameters", []) if x["in"] == "path"}
    for name in re.findall(r"\{(\w+)\}", p):
        if name not in declared:
            bad.append(f"{m} {p} {name}")
check(not bad, "every {path parameter} is declared", str(bad[:3]))

secured = [(p, m, o) for p, m, o in ops if o.get("security")]
check(secured and all(o.get("x-roles") for _, _, o in secured), f"all {len(secured)} secured operations name their roles (x-roles)")
check(all({"401", "403"} <= set(o["responses"]) for _, _, o in secured), "secured operations document 401 and 403")
for prefix, role in (("/api/v1/admin/", ["admin"]), ("/api/v1/employer/", ["employer"])):
    group = [o for p, _, o in ops if p.startswith(prefix)]
    check(group and all(o.get("x-roles") == role for o in group), f"every {prefix}* operation is {role[0]}-only")
public = [o for p, _, o in ops if p in ("/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/jobs")]
check(public and all(o.get("security") == [] for o in public), "login, register and the job list are public")
check("ProblemDetails" in doc["components"]["schemas"], "errors are described as ProblemDetails")

try:
    from openapi_spec_validator import validate
    validate(doc)
    print("ok   openapi-spec-validator accepts the document")
except ImportError:
    print("skip openapi-spec-validator is not installed (pip install openapi-spec-validator)")
except Exception as e:  # noqa: BLE001
    check(False, "openapi-spec-validator accepts the document", str(e)[:300])

if os.environ.get("UPDATE_OPENAPI") == "1":
    with open(SNAPSHOT, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print(f"wrote {SNAPSHOT}")
else:
    try:
        old = open(SNAPSHOT, encoding="utf-8").read().replace("\r\n", "\n")
    except FileNotFoundError:
        old = None
    check(old == text, "docs/api/v1.openapi.json equals the served document (bash scripts/openapi-v1.sh to update)")

if BASE_OFF:
    s, _, _ = get(BASE_OFF + "/openapi/v1.json")
    check(s == 404, "OpenApi__Enabled=false: /openapi/v1.json is 404", str(s))

print(f"\n{'all openapi checks passed' if not fails else str(fails) + ' openapi check(s) FAILED'}")
sys.exit(1 if fails else 0)
