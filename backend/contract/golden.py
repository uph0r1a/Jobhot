#!/usr/bin/env python3
"""
Golden tests for the frozen PHP contract (MIG-01). Standard library only.

The 38 actions of the legacy API (`server/index.php`, `GET|POST /index.php?action=<name>`) are called in a fixed order against a freshly seeded database; each
answer (HTTP status + JSON body, with the volatile values masked) is stored under backend/contract/golden/NNN-name.json. Replaying the same calls against any
backend that claims to speak the legacy contract (the PHP original, or the .NET legacy adapter) must give the same answers.

  # one-off: record from the real PHP (seed only, no backend/db patches: that is the schema PHP was written for)
  bash scripts/check-seed.sh
  python3 backend/contract/golden.py --base http://127.0.0.1:8081 --mysql-cli "mariadb -uroot jobhot" --prepare --record

  # replay / check any backend on a fresh seed (use `bash scripts/reset-db.sh` for the .NET API, which needs the patches)
  python3 backend/contract/golden.py --base http://127.0.0.1:8082 --mysql-cli "mariadb -uroot jobhot" --prepare --target dotnet

`--prepare` sets one known password on every seeded account (they share an unknown one, SEC-23); it needs `php` for the bcrypt hash and writes to the DATABASE
(LOCAL SCRATCH ONLY). The run mutates data: reset the database before and after. `--target dotnet` applies the written-down differences in KNOWN_DIFFERENCES
(each has its reason) and skips the cases that only exist in PHP (it keeps its one-time codes in a table the .NET API does not have).
"""
import argparse
import json
import re
import shlex
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
GOLDEN = HERE / "golden"
PASSWORD = "Passw0rd!golden"
NEW_PASSWORD = "N3wPassw0rd!golden"
ACCOUNTS = {"admin": "admin@jobhot.vn", "seeker": "binh@email.com", "seeker2": "a@email.com", "employer": "b@email.com"}
SUSPENDED = "d@email.com"
FORGED = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6MSwicm9sZSI6ImFkbWluIn0.AAAA"  # {"id":1,"role":"admin"}, signature "AAAA": PHP never checks it

# --------------------------------------------------------------------------------------------------------------------------------------------------------
# The cases, in the order they must run. `as_` = whose token is sent. `capture` keeps a value of the answer's `data` for later `{{name}}` placeholders.
# `sql` runs before the call (PHP-only cases: PHP keeps its one-time codes in `otp_tokens`).
# --------------------------------------------------------------------------------------------------------------------------------------------------------
CASES = []


def case(name, action, as_=None, query=None, body=None, method=None, raw=None, sql=None, php_only=False, capture=None):
    CASES.append(dict(name=name, action=action, as_=as_, query=query or {}, body=body, method=method, raw=raw, sql=sql, php_only=php_only, capture=capture))


# public reads
case("jobs-all", "get-jobs")
case("jobs-keyword", "get-jobs", query={"keyword": "Marketing"})
case("jobs-filters-combined", "get-jobs", query={"workType": "Full-time", "level": "Senior", "location": "Hà Nội"})
case("jobs-category", "get-jobs", query={"category": "Công nghệ thông tin"})
case("jobs-nothing-found", "get-jobs", query={"keyword": "không-có-việc-này"})
case("stats", "get-stats")
case("job-detail", "get-job", query={"id": "5"})
case("job-detail-closed", "get-job", query={"id": "9"})
case("job-detail-not-found", "get-job", query={"id": "9999"})
case("job-detail-no-id", "get-job")
case("categories", "get-categories")
# admin reads
case("admin-users-list-old", "get-users", as_="admin")
case("admin-users-list-old-seeker", "get-users", as_="seeker")
case("admin-users-list-old-anonymous", "get-users")
case("admin-users-list-old-forged-token", "get-users", as_="forged")
case("admin-employers-old", "get-employers", as_="admin")
case("admin-stats", "admin-get-stats", as_="admin")
case("admin-stats-anonymous", "admin-get-stats")
case("admin-stats-seeker", "admin-get-stats", as_="seeker")
case("admin-users", "admin-get-users", as_="admin")
case("admin-jobs", "admin-get-jobs", as_="admin")
case("admin-categories", "admin-get-categories", as_="admin")
# seeker and employer reads
case("saved-jobs", "get-saved-jobs", as_="seeker")
case("saved-jobs-anonymous", "get-saved-jobs")
case("applied-jobs", "get-applied-jobs", as_="seeker")
case("applied-jobs-anonymous", "get-applied-jobs")
case("user-profile", "get-user-profile", as_="seeker")
case("user-profile-anonymous", "get-user-profile")
case("employer-profile", "get-employer-profile", as_="employer")
case("employer-profile-anonymous", "get-employer-profile")
case("jobs-by-industry", "get-jobs-by-industry", as_="seeker")
case("jobs-by-industry-anonymous", "get-jobs-by-industry")
case("job-status", "check-job-status", as_="seeker", query={"job_id": "7"})
case("job-status-not-applied", "check-job-status", as_="seeker", query={"job_id": "1"})
case("job-status-no-job-id", "check-job-status", as_="seeker")
# login and register
case("login-admin", "login", method="POST", body={"email": "admin@jobhot.vn", "password": PASSWORD})
case("login-seeker", "login", method="POST", body={"email": "binh@email.com", "password": PASSWORD})
case("login-employer", "login", method="POST", body={"email": "b@email.com", "password": PASSWORD})
case("login-wrong-password", "login", method="POST", body={"email": "binh@email.com", "password": "sai-mat-khau"})
case("login-unknown-email", "login", method="POST", body={"email": "khong-co@email.com", "password": PASSWORD})
case("login-empty", "login", method="POST", body={"email": "", "password": ""})
case("login-suspended", "login", method="POST", body={"email": SUSPENDED, "password": PASSWORD})
case("register-seeker", "register", method="POST", body={"fullName": "Người Dùng Mới", "email": "moi@example.com", "password": "matkhau-moi-123", "role": "user"})
case("register-employer", "register", method="POST", body={"fullName": "Nhà Tuyển Dụng Mới", "email": "ntd-moi@example.com", "password": "matkhau-moi-123", "role": "employer", "company": "Công ty Mới", "industry": "Công nghệ thông tin"})
case("register-role-admin-becomes-user", "register", method="POST", body={"fullName": "Muốn Làm Admin", "email": "admin-gia@example.com", "password": "matkhau-moi-123", "role": "admin"})
case("register-duplicate-email", "register", method="POST", body={"fullName": "Trùng", "email": "binh@email.com", "password": "matkhau-moi-123"})
case("register-missing-fields", "register", method="POST", body={"fullName": "", "email": "", "password": ""})
case("register-bad-email", "register", method="POST", body={"fullName": "A", "email": "khong-phai-email", "password": "matkhau-moi-123"})
case("register-short-password", "register", method="POST", body={"fullName": "A", "email": "ngan@example.com", "password": "1234567"})
# password reset (the success path needs a one-time code the test plants in PHP's table)
case("forgot-password-unknown-email", "forgot-password", method="POST", body={"email": "khong-co@example.com"})
case("forgot-password-bad-email", "forgot-password", method="POST", body={"email": "khong-phai-email"})
case("verify-otp-missing", "verify-otp", method="POST", body={"email": "binh@email.com", "otp": ""})
case("verify-otp-wrong", "verify-otp", method="POST", body={"email": "binh@email.com", "otp": "000000"})
case("verify-otp-ok", "verify-otp", method="POST", body={"email": "binh@email.com", "otp": "123456"}, php_only=True, capture="verificationToken",
     sql="INSERT INTO otp_tokens (email, otp, expires_at) VALUES ('binh@email.com', '123456', DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE))")
case("verify-otp-used-twice", "verify-otp", method="POST", body={"email": "binh@email.com", "otp": "123456"}, php_only=True)
case("reset-password-missing", "reset-password", method="POST", body={"email": "binh@email.com", "password": "", "verificationToken": ""})
case("reset-password-short", "reset-password", method="POST", body={"email": "binh@email.com", "password": "1234567", "verificationToken": "x"})
case("reset-password-bad-token", "reset-password", method="POST", body={"email": "binh@email.com", "password": NEW_PASSWORD, "verificationToken": "khong.phai.token"})
case("reset-password-other-email", "reset-password", method="POST", body={"email": "c@email.com", "password": NEW_PASSWORD, "verificationToken": "{{verificationToken}}"}, php_only=True)
case("reset-password-ok", "reset-password", method="POST", body={"email": "binh@email.com", "password": NEW_PASSWORD, "verificationToken": "{{verificationToken}}"}, php_only=True)
case("login-after-reset", "login", method="POST", body={"email": "binh@email.com", "password": NEW_PASSWORD}, php_only=True)
# forms
case("contact", "contact", method="POST", body={"name": "Nguyễn Văn An", "email": "an@example.com", "message": "Xin chào JobHot"})
case("contact-missing-fields", "contact", method="POST", body={"name": "", "email": "an@example.com", "message": ""})
case("contact-bad-email", "contact", method="POST", body={"name": "An", "email": "khong-phai-email", "message": "Xin chào"})
case("rating", "submit-rating", method="POST", body={"rating": 5, "comment": "Rất tốt"})
case("rating-out-of-range", "submit-rating", method="POST", body={"rating": 6})
case("send-confirm-email-bad-address", "send-confirm-email", method="POST", body={"email": "khong-phai-email", "name": "An"})
# applying and saving (a@email.com has neither yet)
case("apply", "apply-job", as_="seeker2", method="POST", body={"job_id": 5})
case("apply-duplicate", "apply-job", as_="seeker2", method="POST", body={"job_id": 5})
case("apply-job-not-found", "apply-job", as_="seeker2", method="POST", body={"job_id": 9999})
case("apply-no-job-id", "apply-job", as_="seeker2", method="POST", body={})
case("apply-anonymous", "apply-job", method="POST", body={"job_id": 5})
case("save", "save-job", as_="seeker2", method="POST", body={"job_id": 5})
case("save-again", "save-job", as_="seeker2", method="POST", body={"job_id": 5})
case("save-job-not-found", "save-job", as_="seeker2", method="POST", body={"job_id": 9999})
case("save-no-job-id", "save-job", as_="seeker2", method="POST", body={})
case("save-anonymous", "save-job", method="POST", body={"job_id": 5})
case("saved-jobs-after-save", "get-saved-jobs", as_="seeker2")
case("applied-jobs-after-apply", "get-applied-jobs", as_="seeker2")
case("job-status-after", "check-job-status", as_="seeker2", query={"job_id": "5"})
case("unsave", "unsave-job", as_="seeker2", method="POST", body={"job_id": 5})
case("unsave-anonymous", "unsave-job", method="POST", body={"job_id": 5})
# profiles
case("update-profile", "update-profile", as_="seeker2", method="POST", body={"name": "Nguyễn Văn A", "phone": "0901234567", "industry": "Thiết kế", "position": "Designer", "bio": "Giới thiệu"})
case("update-profile-no-name", "update-profile", as_="seeker2", method="POST", body={"name": ""})
case("update-profile-email-taken", "update-profile", as_="seeker2", method="POST", body={"name": "A", "email": "c@email.com"})
case("update-profile-anonymous", "update-profile", method="POST", body={"name": "A"})
case("user-profile-after-update", "get-user-profile", as_="seeker2")
case("update-employer-profile", "update-employer-profile", as_="employer", method="POST", body={"company": "FPT Software", "email": "b@email.com", "website": "https://fpt.example", "company_size": "1000+", "industry": "Công nghệ thông tin", "bio": "Mô tả"})
case("update-employer-profile-no-company", "update-employer-profile", as_="employer", method="POST", body={"company": ""})
case("update-employer-profile-bad-email", "update-employer-profile", as_="employer", method="POST", body={"company": "FPT", "email": "khong-phai-email"})
case("employer-profile-after-update", "get-employer-profile", as_="employer")
# job administration
case("approve-job", "approve-job", as_="admin", method="POST", body={"job_id": 9})
case("approve-job-not-found", "approve-job", as_="admin", method="POST", body={"job_id": 9999})
case("approve-job-seeker", "approve-job", as_="seeker", method="POST", body={"job_id": 9})
case("approve-job-no-job-id", "approve-job", as_="admin", method="POST", body={})
case("admin-update-job", "admin-update-job", as_="admin", method="POST", body={"id": 8, "status": "pending", "salary": "20 - 30 triệu"})
case("admin-update-job-nothing", "admin-update-job", as_="admin", method="POST", body={"id": 8})
case("admin-update-job-no-id", "admin-update-job", as_="admin", method="POST", body={"status": "active"})
case("admin-update-job-seeker", "admin-update-job", as_="seeker", method="POST", body={"id": 8, "status": "active"})
case("admin-jobs-after-update", "admin-get-jobs", as_="admin")
case("delete-job", "delete-job", as_="admin", method="POST", body={"job_id": 4})
case("delete-job-not-found", "delete-job", as_="admin", method="POST", body={"job_id": 4})
case("delete-job-seeker", "delete-job", as_="seeker", method="POST", body={"job_id": 6})
case("admin-delete-job", "admin-delete-job", as_="admin", method="POST", body={"id": 3})
case("admin-delete-job-no-id", "admin-delete-job", as_="admin", method="POST", body={})
# user administration
case("admin-update-user", "admin-update-user", as_="admin", method="POST", body={"id": 11, "status": "suspended"})
case("admin-update-user-nothing", "admin-update-user", as_="admin", method="POST", body={"id": 11})
case("admin-update-user-no-id", "admin-update-user", as_="admin", method="POST", body={"status": "active"})
case("admin-update-user-seeker", "admin-update-user", as_="seeker", method="POST", body={"id": 11, "status": "active"})
case("login-suspended-by-admin", "login", method="POST", body={"email": "phuong@email.com", "password": PASSWORD})
case("admin-delete-user", "admin-delete-user", as_="admin", method="POST", body={"id": 15})
case("admin-delete-user-no-id", "admin-delete-user", as_="admin", method="POST", body={})
case("admin-users-after", "admin-get-users", as_="admin")
# categories
case("admin-add-category", "admin-add-category", as_="admin", method="POST", body={"name": "Danh mục kiểm thử", "icon": "🧪"})
case("admin-add-category-default-icon", "admin-add-category", as_="admin", method="POST", body={"name": "Danh mục mặc định"})
case("admin-add-category-duplicate", "admin-add-category", as_="admin", method="POST", body={"name": "Danh mục kiểm thử"})
case("admin-add-category-empty", "admin-add-category", as_="admin", method="POST", body={"name": ""})
case("admin-update-category", "admin-update-category", as_="admin", method="POST", body={"id": 17, "name": "Danh mục đã đổi tên", "icon": "🔬"})
case("admin-update-category-no-name", "admin-update-category", as_="admin", method="POST", body={"id": 17, "name": ""})
case("admin-delete-category", "admin-delete-category", as_="admin", method="POST", body={"id": 18})
case("admin-delete-category-no-id", "admin-delete-category", as_="admin", method="POST", body={})
case("admin-categories-after", "admin-get-categories", as_="admin")
case("categories-after", "get-categories")
# forged token (PHP never checks the signature: a frozen defect, see KNOWN_DIFFERENCES)
case("forged-token-admin-stats", "admin-get-stats", as_="forged")
case("forged-token-delete-job", "delete-job", as_="forged", method="POST", body={"job_id": 6})
# envelope errors
case("unknown-action", "no-such-action", method="POST", body={})
case("unknown-action-by-get", "no-such-action")
case("post-action-by-get", "login", method="GET")
case("invalid-json-body", "login", method="POST", raw="{khong-phai-json")
case("json-array-is-not-an-object", "login", method="POST", raw="[1, 2, 3]")

# --------------------------------------------------------------------------------------------------------------------------------------------------------
# Where the .NET legacy adapter is meant to answer differently, and why. Only differences already written down in backend/contract/compare_backends.py,
# docs/status-review.md and the .NET README are listed; a difference that is not here is a bug in the adapter.
# --------------------------------------------------------------------------------------------------------------------------------------------------------
GONE = "action is not served by the legacy adapter (README, 'Planned to be dropped')"
KNOWN_DIFFERENCES = {
    "admin-users-list-old": GONE,
    "admin-users-list-old-seeker": GONE,
    "admin-users-list-old-anonymous": GONE,
    "admin-users-list-old-forged-token": GONE,
    "admin-employers-old": GONE,
    "jobs-by-industry": "get-jobs-by-industry is not served by the legacy adapter; replaced by GET /api/v1/me/recommended-jobs",
    "jobs-by-industry-anonymous": "get-jobs-by-industry is not served by the legacy adapter",
    "send-confirm-email-bad-address": GONE,
    "job-detail-closed": "SEC-05: only active jobs are public, a closed job answers 404",
    "jobs-all": "SEC-05: only active jobs are listed",
    "jobs-keyword": "SEC-05: only active jobs are listed",
    "jobs-filters-combined": "SEC-05: only active jobs are listed",
    "jobs-category": "SEC-05: only active jobs are listed",
    "categories": "UI-04: the icon is an icon key (patch 008), not an emoji; the job counts are the same",
    "categories-after": "UI-04: the icon is an icon key (patch 008)",
    "admin-categories": "UI-04: the icon is an icon key (patch 008)",
    "admin-categories-after": "UI-04: the icon is an icon key (patch 008)",
    "admin-add-category": "UI-04: an emoji sent by an old client is stored as its key",
    "admin-add-category-default-icon": "UI-04: the default icon is the key `folder`",
    "admin-update-category": "UI-04: an emoji sent by an old client is stored as its key",
    "admin-jobs": "patch 004 changes the default status of a new job to pending; the listed columns can differ",
    "admin-jobs-after-update": "see admin-jobs",
    "apply-job-not-found": "SEC-05: .NET also answers 404 for a job that is not active",
    "save-job-not-found": "PHP says 200 and saves nothing (INSERT IGNORE); .NET answers 404",
    "employer-profile": "a seeker reading the employer profile is 403 in .NET; the employer's own is the same",
    "forged-token-admin-stats": "SEC-01: .NET verifies the token signature, a forged token is 401",
    "forged-token-delete-job": "SEC-01: .NET verifies the token signature, a forged token is 401",
    "job-detail-no-id": "id <= 0 is 400 in .NET",
    "register-seeker": "welcome e-mail is sent through the .NET mail queue; the answer is the same",
}
IGNORED_FOR_DOTNET = set(KNOWN_DIFFERENCES)

# --------------------------------------------------------------------------------------------------------------------------------------------------------
JWT = re.compile(r"^[A-Za-z0-9_+/=-]{8,}\.[A-Za-z0-9_+/=-]{8,}\.[A-Za-z0-9_+/=-]*$")  # PHP writes standard base64 (+ and /), not the URL-safe alphabet
STAMP = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$")
VOLATILE_KEYS = {"daysLeft"}
# Lists whose order among equal rows is not part of the contract (`ORDER BY job_count DESC` with no tie-breaker): compared sorted.
UNORDERED = {"categoryStats": lambda row: (-row["job_count"], row["name"])}
RUN_STARTED = datetime.now()


def stamp_is_recent(text):
    try:
        moment = datetime.strptime(text, "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return False
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    return min(abs(moment - RUN_STARTED), abs(moment - now_utc)) < timedelta(days=1)


def normalize(value, key=None):
    """Mask what changes between runs: login tokens, the time a row was created today, a number computed from today's date."""
    if isinstance(value, dict):
        out = {k: normalize(v, k) for k, v in value.items()}
        for key_, order in UNORDERED.items():
            if isinstance(out.get(key_), list):
                out[key_] = sorted(out[key_], key=order)
        return out
    if isinstance(value, list):
        return [normalize(v) for v in value]
    if key in VOLATILE_KEYS and isinstance(value, int):
        return "<computed from today>"
    if isinstance(value, str):
        if JWT.match(value):
            return "<token>"
        if STAMP.match(value) and stamp_is_recent(value):
            return "<now>"
    return value


def http(base, method, path, body=None, raw=None, token=None):
    data = raw.encode() if raw is not None else (None if body is None else json.dumps(body).encode())
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(base + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, response.read().decode()
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode()


def parse(text):
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return {"_raw": text[:200]}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", required=True, help="e.g. http://127.0.0.1:8081")
    ap.add_argument("--mysql-cli", help='e.g. "mariadb -uroot jobhot" (needed by --prepare and by the PHP-only cases)')
    ap.add_argument("--prepare", action="store_true", help="set the known password on every seeded account (writes to the database)")
    ap.add_argument("--record", action="store_true", help="write the answers as the golden files instead of comparing")
    ap.add_argument("--target", choices=("php", "dotnet"), default="php")
    args = ap.parse_args()

    sql = None
    if args.mysql_cli:
        cli = shlex.split(args.mysql_cli) + ["--default-character-set=utf8mb4"]
        sql = lambda q: subprocess.run(cli + ["-e", q], check=True, capture_output=True, text=True).stdout

    if args.prepare:
        if sql is None:
            sys.exit("--prepare needs --mysql-cli")
        hashed = subprocess.run(["php", "-r", f"echo password_hash({PASSWORD!r}, PASSWORD_BCRYPT);"], check=True, capture_output=True, text=True).stdout
        sql(f"UPDATE users SET password = '{hashed}'")

    tokens = {"forged": FORGED}
    for role, email in ACCOUNTS.items():
        status, text = http(args.base, "POST", "/index.php?action=login", {"email": email, "password": PASSWORD})
        body = parse(text)
        if status != 200:
            sys.exit(f"cannot sign in as {role} ({email}): {status} {text[:150]}; run on a freshly seeded database with --prepare")
        tokens[role] = body["data"]["token"]

    GOLDEN.mkdir(exist_ok=True)
    variables, failures, checked, skipped = {}, [], 0, 0
    for number, c in enumerate(CASES, 1):
        if args.target == "dotnet" and c["php_only"]:
            skipped += 1
            continue
        if c["sql"]:
            if sql is None:
                sys.exit(f"case {c['name']} needs --mysql-cli")
            sql(c["sql"])

        method = c["method"] or "GET"
        path = "/index.php?" + urllib.parse.urlencode({"action": c["action"], **c["query"]})
        body = c["body"]
        if body is not None:
            body = json.loads(re.sub(r"\{\{(\w+)\}\}", lambda m: variables[m.group(1)], json.dumps(body, ensure_ascii=False)))
        status, text = http(args.base, method, path, body, c["raw"], tokens.get(c["as_"]))
        answer = parse(text)
        if c["capture"] and isinstance(answer, dict) and answer.get("data"):
            variables[c["capture"]] = answer["data"][c["capture"]]
        shown = {"status": status, "body": normalize(answer)}

        file = GOLDEN / f"{number:03d}-{c['name']}.json"
        if args.record:
            record = {"name": c["name"], "action": c["action"], "request": {"method": method, "query": c["query"], "body": c["body"] if c["raw"] is None else None, "rawBody": c["raw"], "as": c["as_"]}, "response": shown}
            if c["php_only"]:
                record["phpOnly"] = True
            file.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            continue

        want = json.loads(file.read_text(encoding="utf-8"))["response"]
        checked += 1
        if shown == want:
            print(f"PASS {file.stem}")
        elif args.target == "dotnet" and c["name"] in IGNORED_FOR_DOTNET:
            print(f"KNOWN {file.stem}: {KNOWN_DIFFERENCES[c['name']]}")
        else:
            failures.append(file.stem)
            print(f"FAIL {file.stem}\n   want {json.dumps(want, ensure_ascii=False)[:300]}\n   got  {json.dumps(shown, ensure_ascii=False)[:300]}")

    if args.record:
        print(f"recorded {len(CASES)} golden files in {GOLDEN}")
        return 0
    print(f"{checked} checked, {skipped} skipped (PHP-only), {len(failures)} failed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
