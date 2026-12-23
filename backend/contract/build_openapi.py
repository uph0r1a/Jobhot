#!/usr/bin/env python3
"""
Writes docs/api/legacy-php.openapi.json, the OpenAPI 3.0 description of the 38 actions of the frozen PHP API (MIG-01).

What each action ACCEPTS and RULES it enforces come from reading server/index.php (the table below); every response example and every response schema comes
from the golden files that backend/contract/golden.py recorded from the running PHP, so the spec cannot drift from what PHP really answers.

  python3 backend/contract/build_openapi.py            # rewrite the file
  python3 backend/contract/build_openapi.py --check    # exit 1 when the file is out of date (run by scripts/openapi-php.test.mjs)
"""
import glob
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GOLDEN = ROOT / "backend/contract/golden"
OUT = ROOT / "docs/api/legacy-php.openapi.json"
INDEX_PHP = ROOT / "server/index.php"

S = lambda **kw: {"type": "string", **kw}
I = lambda **kw: {"type": "integer", **kw}

# name: (summary, http method, who may call, query params, body {field: (schema, required)}, notes)
# who: "public" | "user" (any valid-looking token) | "admin" (role=admin in the token payload)
A = {
    "get-jobs": ("List jobs, newest first", "GET", "public", {"keyword": S(description="LIKE match on title or company"), "workType": S(), "level": S(), "location": S(description="LIKE match"), "category": S(description="exact category name")}, None,
                 "Returns jobs of EVERY status (pending and closed too); the .NET adapter returns only `active` ones (SEC-05). Each row is `jobs.*` plus `category_name` and `category_icon`."),
    "get-stats": ("Counts for the home page", "GET", "public", {}, None, "`jobs` counts active jobs only."),
    "get-job": ("One job with up to 3 related active jobs", "GET", "public", {"id": I(description="job id")}, None, "Any status is returned, including pending and closed (SEC-05 in .NET). `id` missing or 0 is 400."),
    "get-users": ("All users including admins (old admin list)", "GET", "admin", {}, None, "Dropped from the .NET adapter. The admin check trusts the unsigned token payload."),
    "get-employers": ("All employers (old admin list)", "GET", "admin", {}, None, "Dropped from the .NET adapter."),
    "get-categories": ("Categories with the number of active jobs", "GET", "public", {}, None, "`label` is the category name. When the table is empty PHP answers a built-in list of four instead. A database error is 500."),
    "admin-get-stats": ("Dashboard counters", "GET", "admin", {}, None, "`categoryStats` is ordered by job count; the order among equal counts is not defined."),
    "admin-get-users": ("Users except admins", "GET", "admin", {}, None, None),
    "admin-get-jobs": ("All jobs for moderation", "GET", "admin", {}, None, None),
    "admin-get-categories": ("All categories", "GET", "admin", {}, None, "`SELECT *` from `categories`."),
    "get-saved-jobs": ("The caller's saved jobs", "GET", "user", {}, None, "`daysLeft` is computed from the deadline and today's date (it changes every day); `id` repeats `job_id`."),
    "get-applied-jobs": ("The caller's applications", "GET", "user", {}, None, "The messages of this action are written without Vietnamese diacritics, as PHP has them. `data` is a list, not an object."),
    "get-user-profile": ("The caller's profile", "GET", "user", {}, None, "Any role may call it. Includes the avatar (a data URL) when set."),
    "get-employer-profile": ("The caller's company profile", "GET", "user", {}, None, "No role check: a seeker gets their own row (the .NET adapter answers 403)."),
    "get-jobs-by-industry": ("Active jobs in the caller's industry", "GET", "user", {}, None, "Not served by the .NET adapter (replaced by `GET /api/v1/me/recommended-jobs`). With no industry, all active jobs."),
    "check-job-status": ("Has the caller applied to / saved this job", "GET", "user", {"job_id": I(description="required")}, None, None),
    "update-employer-profile": ("Update the caller's company profile", "POST", "user", {}, {"company": (S(), True), "email": (S(format="email"), False), "phone": (S(), False), "address": (S(), False), "website": (S(), False), "company_size": (S(), False), "industry": (S(), False), "bio": (S(), False)}, "No role check. An empty `email` blanks the stored email."),
    "login": ("Sign in", "POST", "public", {}, {"email": (S(), True), "password": (S(), True)}, "The token is `base64url(header).base64(payload).base64(HMAC-SHA256)` with the payload `{id,email,role,name,exp}` and a 7-day expiry. PHP never verifies the signature when it reads a token back (SEC-01)."),
    "register": ("Create an account", "POST", "public", {}, {"fullName": (S(), True), "email": (S(format="email"), True), "password": (S(minLength=8), True), "industry": (S(), False), "role": (S(enum=["user", "employer"]), False), "avatar": (S(description="data URL; dropped silently when longer than 2,800,000 characters"), False), "company": (S(), False)}, "Any `role` other than `user` / `employer` becomes `user`. A welcome e-mail is attempted; its failure is ignored."),
    "forgot-password": ("Send a one-time code by e-mail", "POST", "public", {}, {"email": (S(format="email"), True)}, "An unknown address answers 200 with the generic message and sends nothing. The success answer (200 `Mã OTP đã được gửi đến email của bạn.`) and the 500 `Không thể gửi email. Thử lại sau.` depend on the mail server, so they are not goldens. The 6-digit code is stored in clear text in `otp_tokens` and expires after 5 minutes."),
    "verify-otp": ("Exchange the code for a reset token", "POST", "public", {}, {"email": (S(), True), "otp": (S(), True)}, "The code is single-use. The `verificationToken` is a signed-looking token that PHP does verify the shape and expiry of (30 minutes), not the signature."),
    "reset-password": ("Set a new password", "POST", "public", {}, {"email": (S(), True), "password": (S(minLength=8), True), "verificationToken": (S(), True)}, "The token must carry the same e-mail. It is not consumed: it can be replayed until it expires."),
    "contact": ("Send a message to the site", "POST", "public", {}, {"name": (S(), True), "email": (S(format="email"), True), "message": (S(), True)}, "Always 200 once the fields are valid, even when the e-mail to the administrator could not be sent. Nothing is stored."),
    "apply-job": ("Apply to a job", "POST", "user", {}, {"job_id": (I(), True)}, "Any job status is accepted; any role may apply."),
    "send-confirm-email": ("Send the welcome e-mail again", "POST", "public", {}, {"email": (S(format="email"), True), "name": (S(), False)}, "Dropped from the .NET adapter. 200 when sent, 500 `Không thể gửi email xác nhận.` when not (depends on the mail server, so only the 400 is a golden)."),
    "save-job": ("Save a job", "POST", "user", {}, {"job_id": (I(), True)}, "`INSERT IGNORE`: saving twice is 200, and so is a job that does not exist (nothing is saved)."),
    "unsave-job": ("Remove a saved job", "POST", "user", {}, {"job_id": (I(), True)}, "200 even when nothing was saved."),
    "approve-job": ("Set a job to active", "POST", "admin", {}, {"job_id": (I(), True)}, "404 when no row changed, which includes a job that is already `active`."),
    "delete-job": ("Delete a job", "POST", "admin", {}, {"job_id": (I(), True)}, "Hard delete."),
    "submit-rating": ("Rate the site", "POST", "public", {}, {"rating": (I(minimum=1, maximum=5), True), "comment": (S(), False)}, "Stores the caller's IP address."),
    "update-profile": ("Update the caller's profile", "POST", "user", {}, {"name": (S(), True), "email": (S(format="email"), False), "avatar": (S(description="data URL; ignored when longer than 2,800,000 characters"), False), "cv": (S(description="base64 file; ignored when longer than 14,000,000 characters"), False), "cvName": (S(), False), "phone": (S(), False), "dob": (S(), False), "gender": (S(), False), "address": (S(), False), "position": (S(), False), "experience": (S(), False), "skills": (S(), False), "industry": (S(), False), "bio": (S(), False)}, "A field left out or empty is stored as NULL. The answer repeats name, email, avatar, industry, position and cv_name."),
    "admin-update-user": ("Change a user", "POST", "admin", {}, {"id": (I(), True), "full_name": (S(), False), "email": (S(), False), "status": (S(), False), "role": (S(), False)}, "At least one of the four fields. Values are not validated. Never changes an admin account; a missing id still answers 200."),
    "admin-delete-user": ("Delete a user", "POST", "admin", {}, {"id": (I(), True)}, "Never deletes an admin account; a missing id still answers 200."),
    "admin-update-job": ("Change a job", "POST", "admin", {}, {"id": (I(), True), "status": (S(), False), "title": (S(), False), "company": (S(), False), "location": (S(), False), "salary": (S(), False)}, "At least one of the five fields. Values are not validated; a missing id still answers 200."),
    "admin-delete-job": ("Delete a job", "POST", "admin", {}, {"id": (I(), True)}, "A missing id still answers 200."),
    "admin-add-category": ("Add a category", "POST", "admin", {}, {"name": (S(), True), "icon": (S(default="📂"), False)}, "A name that already exists is 409. The answer carries the new id as a string."),
    "admin-update-category": ("Rename a category", "POST", "admin", {}, {"id": (I(), True), "name": (S(), True), "icon": (S(), False)}, "An omitted icon is stored as the empty string."),
    "admin-delete-category": ("Delete a category", "POST", "admin", {}, {"id": (I(), True)}, "Its jobs keep existing with no category."),
}


def php_actions():
    return re.findall(r"if \(\$action === '([a-z-]+)'\)", INDEX_PHP.read_text(encoding="utf-8"))


def infer(value):
    """A JSON schema that describes the example (all that was seen; null-able where null was seen)."""
    if value is None:
        return {"nullable": True}
    if isinstance(value, bool):
        return {"type": "boolean"}
    if isinstance(value, int):
        return {"type": "integer"}
    if isinstance(value, float):
        return {"type": "number"}
    if isinstance(value, str):
        return {"type": "string"}
    if isinstance(value, list):
        return {"type": "array", "items": infer(value[0]) if value else {}}
    return {"type": "object", "properties": {k: infer(v) for k, v in value.items()}}


def merge(a, b):
    """Union of two inferred schemas for the same position (a field null in one example and a string in another is a nullable string)."""
    if not a or a == {"nullable": True}:
        return {**b, "nullable": True} if b and b != {"nullable": True} else a or b
    if not b or b == {"nullable": True}:
        return {**a, "nullable": True} if a != {"nullable": True} else a
    if a.get("type") == "object" and b.get("type") == "object":
        keys = {**a["properties"], **b["properties"]}
        return {"type": "object", "properties": {k: merge(a["properties"].get(k, {}), b["properties"].get(k, {})) for k in keys}, **({"nullable": True} if a.get("nullable") or b.get("nullable") else {})}
    if a.get("type") == "array" and b.get("type") == "array":
        return {"type": "array", "items": merge(a["items"], b["items"])}
    return {**a, **({"nullable": True} if b.get("nullable") else {})}


def trim(value, keep=3):
    """Examples show at most three rows of a long list; the golden files keep all of them."""
    if isinstance(value, list):
        return [trim(v, keep) for v in value[:keep]]
    if isinstance(value, dict):
        return {k: trim(v, keep) for k, v in value.items()}
    return value


def goldens():
    out = {}
    for path in sorted(glob.glob(str(GOLDEN / "*.json"))):
        g = json.loads(Path(path).read_text(encoding="utf-8"))
        g["file"] = Path(path).stem
        out.setdefault(g["action"], []).append(g)
    return out


def build():
    seen = set(php_actions())
    assert seen == set(A), f"server/index.php and the table differ: only in PHP {sorted(seen - set(A))}, only here {sorted(set(A) - seen)}"
    by_action = goldens()
    paths = {}
    for action, (summary, method, who, query, body, notes) in A.items():
        runs = by_action.get(action, [])
        responses, schemas = {}, {}
        for g in runs:
            status = str(g["response"]["status"])
            example = g["response"]["body"]
            entry = responses.setdefault(status, {"description": example.get("message", "") if isinstance(example, dict) else "", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Envelope"}, "examples": {}}}, "x-golden": []})
            entry["content"]["application/json"]["examples"][g["name"]] = {"summary": g["name"], "value": trim(example)}
            entry["x-golden"].append(g["file"])
            if status == "200" and isinstance(example, dict) and isinstance(example.get("data"), (dict, list)):
                schemas[status] = merge(schemas.get(status, {}), infer(example["data"]))
        for status, schema in schemas.items():
            responses[status]["content"]["application/json"]["schema"] = {"allOf": [{"$ref": "#/components/schemas/Envelope"}, {"type": "object", "properties": {"data": schema}}]}
        op = {
            "operationId": re.sub(r"-(\w)", lambda m: m.group(1).upper(), action),
            "summary": summary,
            "tags": [{"public": "Public", "user": "Signed-in user", "admin": "Administrator"}[who]],
            "x-action": action,
            "x-who": who,
            "parameters": [{"name": "action", "in": "query", "required": True, "schema": {"type": "string", "enum": [action]}}]
            + [{"name": n, "in": "query", "required": n in ("id", "job_id"), "schema": s, "description": s.get("description", "")} for n, s in query.items()],
            "responses": dict(sorted(responses.items())) or {"default": {"description": "see the notes"}},
        }
        if who != "public":
            op["security"] = [{"bearerAuth": []}]
            op["x-role"] = "admin" if who == "admin" else "any signed-in role"
        if body is not None:
            op["requestBody"] = {"required": True, "content": {"application/json": {"schema": {"type": "object", "required": [k for k, (_, req) in body.items() if req], "properties": {k: s for k, (s, _) in body.items()}}}}}
        if notes:
            op["description"] = notes
        paths[f"/index.php?action={action}"] = {method.lower(): op}

    return {
        "openapi": "3.0.3",
        "info": {
            "title": "JobHot legacy PHP API (frozen contract)",
            "version": "php-2026-12-22",
            "description": "The 38 actions of `server/index.php` as they behave today, written down before the PHP code is retired (MIG-01). Every action is `GET|POST /index.php?action=<name>`; "
            "the OpenAPI path keys carry the query string only so that the 38 operations can be told apart. Every answer is `{success, message, data}`.\n\n"
            "**This is a description of a defective API, kept for compatibility, not a design to copy.** Known defects are marked in each operation and listed under `x-known-defects`. "
            "Golden answers: `backend/contract/golden/` (recorded with `backend/contract/golden.py` from the real PHP on the committed seed); examples below are those answers. "
            "The .NET API serves 34 of these actions through its legacy adapter; the differences are in `KNOWN_DIFFERENCES` in `golden.py`.",
            "x-known-defects": [
                "SEC-01: the bearer token's signature is never checked; any base64 payload `{\"id\":1,\"role\":\"admin\"}` is an administrator.",
                "SEC-05: get-jobs and get-job return pending and closed jobs to everyone.",
                "A one-time password is stored in clear text and a reset token can be replayed until it expires.",
                "Roles are not checked on get-employer-profile, update-employer-profile and apply-job.",
                "admin-update-* actions do not validate values and answer 200 for ids that do not exist.",
                "Messages of get-applied-jobs are written without diacritics; `data` is a list there and an object elsewhere.",
            ],
        },
        "servers": [{"url": "http://127.0.0.1:8081", "description": "php -S 127.0.0.1:8081 -t server"}],
        "tags": [{"name": "Public"}, {"name": "Signed-in user"}, {"name": "Administrator"}],
        "paths": paths,
        "components": {
            "securitySchemes": {"bearerAuth": {"type": "http", "scheme": "bearer", "bearerFormat": "JWT-like (HS256, signature not verified by PHP)"}},
            "schemas": {"Envelope": {"type": "object", "required": ["success", "message", "data"], "properties": {"success": {"type": "boolean"}, "message": {"type": "string"}, "data": {"description": "an object, or a list for a few actions; `[]` on errors"}}}},
        },
    }


def main():
    text = json.dumps(build(), ensure_ascii=False, indent=2) + "\n"
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != text:
            print(f"{OUT} is out of date: run python3 backend/contract/build_openapi.py")
            return 1
        print("openapi is up to date")
        return 0
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {OUT} ({len(A)} operations)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
