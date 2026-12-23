#!/usr/bin/env python3
"""
MIG-07: read-only comparison of the two back ends while both run on staging. Standard library only.

  legacy PHP (its own, OLD-schema database: a restore of the production dump)      the .NET API (the NEW database made by backend/import/legacy_import.py)
        GET /index.php?action=...                                  <-- same people, same data -->            GET /api/v1/...

It answers one question: **did the import and the rewrite keep everything the site shows?** (compare_backends.py and golden.py answer a different one on a
scratch database, and they write.) This tool never writes: every request is a GET, except the two sign-in POSTs, and it refuses to send anything else
(`ReadOnlyViolation`). Run the PHP side on a database user that cannot write either (deploy/docker-compose.parallel.yml starts MariaDB read-only).

  SHADOW_SEEKER_PASSWORD=... SHADOW_EMPLOYER_PASSWORD=... SHADOW_ADMIN_PASSWORD=... \\
  python3 backend/contract/shadow_compare.py --php http://127.0.0.1:8081 --dotnet https://staging.jobhot.example \\
      --seeker a@email.com --employer b@email.com --admin admin@jobhot.vn --report shadow-report.json

Accounts are optional (skipped without an e-mail); passwords come from the environment, never from the command line. Both back ends keep the bcrypt hashes
(MIG-04), so one password works on both sides. Use a seeker and an employer who really have saved jobs, applications and a profile.

What is compared is a PROJECTION of each answer, so the differences on purpose never show up as noise: field names (snake_case vs camelCase), time zones,
avatars (data URI vs file URL), the visibility rule (SEC-05: only active jobs whose deadline has not passed are public; PHP lists everything), the merged
duplicate categories (BUG-13). Every line of the report has a level:
  same        identical after projection
  note        a known, harmless kind of difference (listed, never fails the run): e.g. a category that exists on one side only, a category count that differs
  DIFFERENT   something the site shows is not the same: a missing or extra job, another title/salary/status, a missing application, another profile field.
Exit code 0 = no DIFFERENT, 1 = at least one, 2 = a back end could not be reached or an account could not sign in.
`--selftest` runs the tool against two small in-process fake back ends (no network needed).
"""
import argparse
import json
import os
import re
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class ReadOnlyViolation(Exception):
    pass


class Unreachable(Exception):
    pass


# ---------------------------------------------------------------------------------------------------------------------------------------------------
# HTTP (GET only; the two sign-in POSTs are the single exception)
# ---------------------------------------------------------------------------------------------------------------------------------------------------
LOGIN_PATHS = ("/index.php?action=login", "/api/v1/auth/login")


def fetch(base, method, path, body=None, token=None):
    if method != "GET" and not (method == "POST" and path in LOGIN_PATHS):
        raise ReadOnlyViolation(f"{method} {path}")
    headers = {"Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(base.rstrip("/") + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            status, text = response.status, response.read().decode("utf8", "replace")
    except urllib.error.HTTPError as error:
        status, text = error.code, error.read().decode("utf8", "replace")
    except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as error:
        raise Unreachable(f"{base}: {error}") from error
    try:
        return status, json.loads(text) if text else None
    except ValueError:
        return status, {"_raw": text[:200]}


def php(base, action, query=None, token=None):
    qs = urllib.parse.urlencode({"action": action, **(query or {})})
    status, body = fetch(base, "GET", f"/index.php?{qs}", token=token)
    data = body.get("data") if isinstance(body, dict) else None
    return status, data


def net(base, path, token=None):
    return fetch(base, "GET", path, token=token)


def net_pages(base, path, token=None, size=100):
    """Every item of a paged v1 list (`{items, page, pageSize, total}`)."""
    items, page = [], 1
    while True:
        sep = "&" if "?" in path else "?"
        status, body = net(base, f"{path}{sep}page={page}&pageSize={size}", token)
        if status != 200 or not isinstance(body, dict):
            return status, None
        items += body.get("items", [])
        if len(items) >= body.get("total", 0) or not body.get("items"):
            return status, items
        page += 1


# ---------------------------------------------------------------------------------------------------------------------------------------------------
# Findings
# ---------------------------------------------------------------------------------------------------------------------------------------------------
class Report:
    def __init__(self):
        self.rows = []

    def add(self, level, area, key, detail=""):
        self.rows.append({"level": level, "area": area, "key": str(key), "detail": detail})

    def same(self, area, key, detail=""):
        self.add("same", area, key, detail)

    def note(self, area, key, detail):
        self.add("note", area, key, detail)

    def diff(self, area, key, detail):
        self.add("DIFFERENT", area, key, detail)

    def count(self, level):
        return sum(1 for r in self.rows if r["level"] == level)


def text(value):
    """Projection of a text value: no NULL/empty difference, no whitespace noise."""
    return re.sub(r"\s+", " ", str(value)).strip() if value is not None else ""


def money(value):
    """'15 - 20 triệu' and '15-20 triệu' are the same salary."""
    return re.sub(r"\s*-\s*", "-", text(value)).lower()


def visible(job, today):
    """The public rule of the .NET API (SEC-05 + the deadline): active, and not past its deadline."""
    deadline = text(job.get("deadline"))
    return job.get("status") == "active" and (deadline == "" or deadline >= today)


JOB_FIELDS = [("title", "title", text), ("company", "company", text), ("location", "location", text), ("work_type", "workType", text), ("level", "level", text), ("salary", "salary", money)]
DETAIL_FIELDS = JOB_FIELDS + [("description", "description", text), ("requirements", "requirements", text), ("benefits", "benefits", text), ("responsibilities", "responsibilities", text),
                              ("quantity", "quantity", text), ("gender", "gender", text), ("experience", "experience", text)]


def compare_fields(report, area, key, old, new, fields):
    wrong = [f"{o_name}: PHP {old_value!r} vs .NET {new_value!r}" for o_name, n_name, norm in fields
             if (old_value := norm(old.get(o_name))) != (new_value := norm(new.get(n_name)))]
    if wrong:
        report.diff(area, key, "; ".join(wrong))
    else:
        report.same(area, key)


def compare_id_sets(report, area, old_ids, new_ids, what):
    for missing in sorted(old_ids - new_ids):
        report.diff(area, missing, f"{what} {missing} is on the PHP side only")
    for extra in sorted(new_ids - old_ids):
        report.diff(area, extra, f"{what} {extra} is on the .NET side only")
    return old_ids & new_ids


# ---------------------------------------------------------------------------------------------------------------------------------------------------
# The comparisons
# ---------------------------------------------------------------------------------------------------------------------------------------------------
def compare_public(report, php_base, net_base, sample, today):
    status, data = php(php_base, "get-jobs")
    if status != 200 or not data:
        raise Unreachable(f"PHP get-jobs answered {status}")
    php_all = {int(j["id"]): j for j in data["jobs"]}
    php_public = {i: j for i, j in php_all.items() if visible(j, today)}
    n_status, n_items = net_pages(net_base, "/api/v1/jobs")
    if n_status != 200 or n_items is None:
        raise Unreachable(f".NET /api/v1/jobs answered {n_status}")
    net_public = {int(j["id"]): j for j in n_items}

    # jobs list
    both = compare_id_sets(report, "jobs", set(php_public), set(net_public), "job")
    for job_id in sorted(both):
        compare_fields(report, "jobs", job_id, php_public[job_id], net_public[job_id], JOB_FIELDS)
    hidden = len(php_all) - len(php_public)
    report.note("jobs", "visibility", f"{hidden} of {len(php_all)} PHP jobs are not public in .NET (pending, closed or past their deadline) and are left out on purpose (SEC-05)")

    # job detail
    ids = sorted(both)
    chosen = ids if len(ids) <= sample else ids[: sample - 5] + ids[-5:]
    for job_id in chosen:
        p_status, p = php(php_base, "get-job", {"id": job_id})
        n_status, n = net(net_base, f"/api/v1/jobs/{job_id}")
        if p_status != 200 or n_status != 200:
            report.diff("job-detail", job_id, f"status PHP {p_status} vs .NET {n_status}")
            continue
        compare_fields(report, "job-detail", job_id, p, n.get("job", {}), DETAIL_FIELDS)
    for job_id in sorted(php_all):
        if job_id in php_public:
            continue
        n_status, _ = net(net_base, f"/api/v1/jobs/{job_id}")
        if n_status == 404:
            report.same("job-hidden", job_id, "not public in .NET (404)")
        else:
            report.diff("job-hidden", job_id, f"PHP status {php_all[job_id].get('status')!r} / deadline {php_all[job_id].get('deadline')!r} is not public, but .NET answered {n_status}")
        if len([r for r in report.rows if r["area"] == "job-hidden"]) >= sample:
            break

    # categories
    c_status, c = php(php_base, "get-categories")
    n_status, n_cats = net_pages(net_base, "/api/v1/categories")
    if c_status == 200 and n_status == 200 and n_cats is not None:
        php_counts = {text(x["label"]): int(x["count"]) for x in (c or {}).get("categories", [])}
        net_counts = {text(x["name"]): int(x["jobCount"]) for x in n_cats}
        for name in sorted(php_counts.keys() & net_counts.keys()):
            if php_counts[name] == net_counts[name]:
                report.same("categories", name)
            else:
                report.note("categories", name, f"job count PHP {php_counts[name]} vs .NET {net_counts[name]} (PHP counts every active job, .NET only public ones)")
        for name in sorted(php_counts.keys() - net_counts.keys()):
            report.note("categories", name, "only on the PHP side (a duplicate merged by the import, BUG-13?)")
        for name in sorted(net_counts.keys() - php_counts.keys()):
            report.note("categories", name, "only on the .NET side")
    else:
        report.diff("categories", "-", f"status PHP {c_status} vs .NET {n_status}")

    # stats
    s_status, s = php(php_base, "get-stats")
    n_status, n = net(net_base, "/api/v1/stats")
    if s_status == 200 and n_status == 200:
        for php_key, net_key in (("candidates", "candidates"), ("companies", "companies")):
            (report.same if int(s[php_key]) == int(n[net_key]) else report.diff)("stats", php_key, "" if int(s[php_key]) == int(n[net_key]) else f"PHP {s[php_key]} vs .NET {n[net_key]}")
        expected = len(php_public)
        (report.same if int(n["jobs"]) == expected else report.diff)("stats", "jobs", "" if int(n["jobs"]) == expected else f".NET says {n['jobs']} public jobs, the PHP list has {expected} (active and not expired)")
    else:
        report.diff("stats", "-", f"status PHP {s_status} vs .NET {n_status}")
    return php_public


def sign_in(php_base, net_base, email, password):
    p_status, p = fetch(php_base, "POST", "/index.php?action=login", {"email": email, "password": password})
    n_status, n = fetch(net_base, "POST", "/api/v1/auth/login", {"email": email, "password": password})
    p_token = ((p or {}).get("data") or {}).get("token") if p_status == 200 else None
    n_token = (n or {}).get("accessToken") if n_status == 200 else None
    return p_token, n_token, (p_status, n_status)


def compare_seeker(report, php_base, net_base, tokens, public_ids):
    p_token, n_token = tokens
    p_status, p = php(php_base, "get-saved-jobs", token=p_token)
    n_status, n = net_pages(net_base, "/api/v1/me/saved-jobs", n_token)
    if p_status == 200 and n_status == 200 and n is not None:
        php_saved = {int(j["job_id"]): j for j in (p or {}).get("jobs", [])}
        net_saved = {int(j["jobId"]): j for j in n}
        for job_id in sorted(php_saved.keys() - net_saved.keys()):
            if job_id in public_ids:
                report.diff("saved-jobs", job_id, f"job {job_id} is saved in PHP and public, but missing from .NET")
            else:
                report.note("saved-jobs", job_id, "saved in PHP, not listed in .NET because the job is no longer public")
        for job_id in sorted(net_saved.keys() - php_saved.keys()):
            report.diff("saved-jobs", job_id, f"job {job_id} is saved in .NET only")
        for job_id in sorted(php_saved.keys() & net_saved.keys()):
            compare_fields(report, "saved-jobs", job_id, php_saved[job_id], net_saved[job_id], [("title", "title", text), ("company", "company", text)])
    else:
        report.diff("saved-jobs", "-", f"status PHP {p_status} vs .NET {n_status}")

    p_status, p = php(php_base, "get-applied-jobs", token=p_token)
    n_status, n = net_pages(net_base, "/api/v1/me/applications", n_token)
    if p_status == 200 and n_status == 200 and n is not None:
        php_apps = {int(a["id"]): a for a in (p or [])}
        net_apps = {int(a["id"]): a for a in n}
        for app_id in compare_id_sets(report, "applications", set(php_apps), set(net_apps), "application"):
            compare_fields(report, "applications", app_id, php_apps[app_id], net_apps[app_id], [("job_id", "jobId", text), ("status", "status", text), ("title", "title", text), ("company", "company", text)])
    else:
        report.diff("applications", "-", f"status PHP {p_status} vs .NET {n_status}")

    p_status, p = php(php_base, "get-user-profile", token=p_token)
    n_status, n = net(net_base, "/api/v1/me/profile", n_token)
    if p_status == 200 and n_status == 200:
        fields = [("full_name", "fullName", text), ("email", "email", text), ("phone", "phone", text), ("dob", "dob", text), ("gender", "gender", text), ("address", "address", text),
                  ("position", "position", text), ("experience", "experience", text), ("skills", "skills", text), ("industry", "industry", text), ("bio", "bio", text),
                  ("education", "education", text), ("cv_name", "cvName", text)]
        compare_fields(report, "profile", "seeker", p, n, fields)
        report.note("profile", "avatar", "not compared: PHP keeps a data URI, .NET a file URL")
    else:
        report.diff("profile", "seeker", f"status PHP {p_status} vs .NET {n_status}")


def compare_employer(report, php_base, net_base, tokens):
    p_token, n_token = tokens
    p_status, p = php(php_base, "get-employer-profile", token=p_token)
    n_status, n = net(net_base, "/api/v1/employer/company", n_token)
    if p_status == 200 and n_status == 200:
        fields = [("full_name", "fullName", text), ("email", "email", text), ("company", "company", text), ("industry", "industry", text), ("phone", "phone", text),
                  ("address", "address", text), ("bio", "bio", text), ("website", "website", text), ("company_size", "companySize", text)]
        compare_fields(report, "company", "employer", p, n, fields)
    else:
        report.diff("company", "employer", f"status PHP {p_status} vs .NET {n_status}")


def compare_admin(report, php_base, net_base, tokens):
    p_token, n_token = tokens
    p_status, p = php(php_base, "admin-get-stats", token=p_token)
    n_status, n = net(net_base, "/api/v1/admin/stats", n_token)
    if p_status == 200 and n_status == 200:
        names = ["totalUsers", "totalEmployers", "totalSeekers", "totalCategories", "totalApplications"]
        wrong = [f"{k}: PHP {p.get(k)} vs .NET {n.get(k)}" for k in names if text(p.get(k)) != text(n.get(k))]
        # PHP counts every job; .NET counts the same rows minus soft-deleted ones: equal unless something was deleted since the dump.
        wrong += [f"{k}: PHP {p.get(k)} vs .NET {n.get(k)}" for k in ("totalJobs", "activeJobs", "pendingJobs") if text(p.get(k)) != text(n.get(k))]
        (report.diff if wrong else report.same)("admin-stats", "totals", "; ".join(wrong))
    else:
        report.diff("admin-stats", "totals", f"status PHP {p_status} vs .NET {n_status}")

    p_status, p = php(php_base, "admin-get-users", token=p_token)
    n_status, n = net_pages(net_base, "/api/v1/admin/users", n_token)
    if p_status == 200 and n_status == 200 and n is not None:
        rows = p if isinstance(p, list) else next((v for v in (p or {}).values() if isinstance(v, list)), [])
        php_users = {int(u["id"]): u for u in rows}
        net_users = {int(u["id"]): u for u in n}
        for user_id in compare_id_sets(report, "admin-users", set(php_users), set(net_users), "account"):
            compare_fields(report, "admin-users", user_id, php_users[user_id], net_users[user_id], [("full_name", "fullName", text), ("email", "email", text), ("role", "role", text), ("status", "status", text)])
    else:
        report.diff("admin-users", "-", f"status PHP {p_status} vs .NET {n_status}")


def run(args, report=None):
    report = report or Report()
    today = (args.today or date.today().isoformat())
    public = compare_public(report, args.php, args.dotnet, args.sample, today)
    for role, email, compare in (("seeker", args.seeker, None), ("employer", args.employer, None), ("admin", args.admin, None)):
        if not email:
            continue
        password = os.environ.get(f"SHADOW_{role.upper()}_PASSWORD")
        if not password:
            raise Unreachable(f"SHADOW_{role.upper()}_PASSWORD is not set (the password of {email}; it is read from the environment, never from the command line)")
        p_token, n_token, statuses = sign_in(args.php, args.dotnet, email, password)
        if not p_token or not n_token:
            raise Unreachable(f"{role} {email} could not sign in on both sides (PHP {statuses[0]}, .NET {statuses[1]})")
        tokens = (p_token, n_token)
        if role == "seeker":
            compare_seeker(report, args.php, args.dotnet, tokens, set(public))
        elif role == "employer":
            compare_employer(report, args.php, args.dotnet, tokens)
        else:
            compare_admin(report, args.php, args.dotnet, tokens)
    return report


def print_report(report, verbose):
    by_area = {}
    for row in report.rows:
        by_area.setdefault(row["area"], {"same": 0, "note": 0, "DIFFERENT": 0})[row["level"]] += 1
    print(f"{'area':16} {'same':>6} {'note':>6} {'DIFFERENT':>10}")
    for area, counts in by_area.items():
        print(f"{area:16} {counts['same']:>6} {counts['note']:>6} {counts['DIFFERENT']:>10}")
    for row in report.rows:
        if row["level"] == "DIFFERENT" or (verbose and row["level"] == "note"):
            print(f"  {row['level']:9} {row['area']} {row['key']}: {row['detail']}")
    print(f"shadow-compare: {report.count('same')} same, {report.count('note')} note(s), {report.count('DIFFERENT')} DIFFERENT")


# ---------------------------------------------------------------------------------------------------------------------------------------------------
# Self test: two fake back ends
# ---------------------------------------------------------------------------------------------------------------------------------------------------
def fake_job(i, **extra):
    base = {"id": i, "title": f"Job {i}", "company": f"Co {i % 3}", "location": "Hà Nội", "work_type": "Full-time", "level": "Junior", "salary": "10 - 15 triệu", "description": f"d{i}",
            "requirements": "r", "benefits": "b", "responsibilities": "x", "quantity": 2, "gender": "any", "experience": "1 năm", "status": "active", "deadline": "2099-01-01"}
    base.update(extra)
    return base


class FakeWorld:
    def __init__(self):
        self.jobs = [fake_job(1), fake_job(2), fake_job(3, status="closed"), fake_job(4, deadline="2000-01-01"), fake_job(5, status="pending")]
        self.net_jobs = [dict(j) for j in self.jobs]  # the .NET side's own copy, so a test can make the two disagree
        self.saved = [1, 2]
        self.hits = []  # (method, path) of every request, to prove the tool is read-only
        self.net_jobs_override = {}


def make_php(world):
    class H(BaseHTTPRequestHandler):
        def reply(self, status, data):
            raw = json.dumps({"success": status == 200, "message": "x", "data": data}).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            world.hits.append(("GET", self.path))
            q = urllib.parse.urlparse(self.path)
            params = urllib.parse.parse_qs(q.query)
            action = params.get("action", [""])[0]
            if action == "get-jobs":
                return self.reply(200, {"jobs": world.jobs})
            if action == "get-job":
                job = next((j for j in world.jobs if j["id"] == int(params["id"][0])), None)
                return self.reply(200, job) if job else self.reply(404, [])
            if action == "get-categories":
                return self.reply(200, {"categories": [{"label": "IT", "icon": "💻", "count": 2}, {"label": "Old duplicate", "icon": "x", "count": 0}]})
            if action == "get-stats":
                return self.reply(200, {"jobs": 4, "companies": 3, "candidates": 7})
            if action == "get-saved-jobs":
                return self.reply(200, {"jobs": [{"job_id": i, "title": f"Job {i}", "company": f"Co {i % 3}"} for i in world.saved]})
            if action == "get-applied-jobs":
                return self.reply(200, [{"id": 1, "job_id": 1, "status": "new", "title": "Job 1", "company": "Co 1"}])
            if action == "get-user-profile":
                return self.reply(200, {"full_name": "Seeker", "email": "s@x.test", "phone": "", "skills": "a, b"})
            return self.reply(404, [])

        def do_POST(self):
            world.hits.append(("POST", self.path))
            self.reply(200, {"token": "php-token"})

        def log_message(self, *a):
            pass

    return H


def make_net(world):
    class H(BaseHTTPRequestHandler):
        def reply(self, status, body):
            raw = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            world.hits.append(("GET", self.path))
            q = urllib.parse.urlparse(self.path)
            params = urllib.parse.parse_qs(q.query)
            visible_jobs = [j for j in world.net_jobs if j["status"] == "active" and j["deadline"] >= "2024"]
            proj = lambda j: {**{"id": j["id"], "title": j["title"], "company": j["company"], "location": j["location"], "workType": j["work_type"], "level": j["level"], "salary": j["salary"]},
                              **world.net_jobs_override.get(j["id"], {})}
            if q.path == "/api/v1/jobs":
                return self.reply(200, {"items": [proj(j) for j in visible_jobs], "page": 1, "pageSize": 100, "total": len(visible_jobs)})
            if q.path.startswith("/api/v1/jobs/"):
                job = next((j for j in visible_jobs if j["id"] == int(q.path.rsplit("/", 1)[1])), None)
                if not job:
                    return self.reply(404, {"code": "job.not_found"})
                full = {**proj(job), **{k: job[k] for k in ("description", "requirements", "benefits", "responsibilities", "quantity", "gender", "experience")}}
                return self.reply(200, {"job": full, "relatedJobs": []})
            if q.path == "/api/v1/categories":
                return self.reply(200, {"items": [{"id": 1, "name": "IT", "icon": "code", "jobCount": 2}], "page": 1, "pageSize": 100, "total": 1})
            if q.path == "/api/v1/stats":
                return self.reply(200, {"jobs": 2, "companies": 3, "candidates": 7})
            if q.path == "/api/v1/me/saved-jobs":
                items = [{"jobId": i, "title": f"Job {i}", "company": f"Co {i % 3}"} for i in world.saved if i in {j["id"] for j in visible_jobs}]
                return self.reply(200, {"items": items, "page": 1, "pageSize": 100, "total": len(items)})
            if q.path == "/api/v1/me/applications":
                return self.reply(200, {"items": [{"id": 1, "jobId": 1, "status": "new", "title": "Job 1", "company": "Co 1"}], "page": 1, "pageSize": 100, "total": 1})
            if q.path == "/api/v1/me/profile":
                return self.reply(200, {"fullName": "Seeker", "email": "s@x.test", "phone": None, "skills": "a,  b"})
            return self.reply(404, {})

        def do_POST(self):
            world.hits.append(("POST", self.path))
            self.reply(200, {"accessToken": "net-token"})

        def log_message(self, *a):
            pass

    return H


def selftest():
    failures = []

    def expect(name, ok):
        print(("PASS " if ok else "FAIL ") + name)
        if not ok:
            failures.append(name)

    world = FakeWorld()
    servers = [ThreadingHTTPServer(("127.0.0.1", 0), make_php(world)), ThreadingHTTPServer(("127.0.0.1", 0), make_net(world))]
    for s in servers:
        threading.Thread(target=s.serve_forever, daemon=True).start()
    php_url, net_url = (f"http://127.0.0.1:{s.server_address[1]}" for s in servers)
    os.environ["SHADOW_SEEKER_PASSWORD"] = "unused-by-the-fakes"  # pragma: allowlist secret
    ns = lambda **kw: argparse.Namespace(php=php_url, dotnet=net_url, seeker="s@x.test", employer=None, admin=None, sample=25, today="2026-01-01", report=None, verbose=False, **kw)

    report = run(ns())
    expect("identical data: no DIFFERENT", report.count("DIFFERENT") == 0)
    expect("the hidden PHP jobs (closed, expired, pending) are explained, not flagged", any(r["area"] == "jobs" and r["key"] == "visibility" for r in report.rows) and report.count("DIFFERENT") == 0)
    expect("hidden jobs are checked to be 404 in .NET", sum(1 for r in report.rows if r["area"] == "job-hidden" and r["level"] == "same") == 3)
    expect("a category that exists on one side only is a note", any(r["area"] == "categories" and r["level"] == "note" for r in report.rows))
    expect("whitespace and NULL-vs-empty are not differences (salary '10 - 15', skills 'a,  b', phone '' vs null)", report.count("DIFFERENT") == 0)
    expect("read-only: every request is a GET except the two sign-ins", all(m == "GET" or p in LOGIN_PATHS for m, p in world.hits))
    expect("both sign-ins happened", sum(1 for m, p in world.hits if m == "POST") == 2)

    world.net_jobs_override[2] = {"salary": "99 triệu"}
    r = run(ns())
    expect("a changed salary is DIFFERENT and says which field", any(x["level"] == "DIFFERENT" and x["area"] == "jobs" and "salary" in x["detail"] for x in r.rows))
    world.net_jobs_override.clear()

    gone = world.net_jobs.pop(1)
    r = run(ns())
    expect("a public job missing on the .NET side is DIFFERENT", any(x["level"] == "DIFFERENT" and x["area"] == "jobs" and "PHP side only" in x["detail"] for x in r.rows))
    world.net_jobs.insert(1, gone)
    world.net_jobs.append(fake_job(6))
    r = run(ns())
    expect("a job that exists only in .NET is DIFFERENT", any(x["level"] == "DIFFERENT" and x["area"] == "jobs" and ".NET side only" in x["detail"] for x in r.rows))
    world.net_jobs.pop()

    world.saved = [1, 2, 3]
    r = run(ns())
    expect("a saved job that is no longer public is a note, not a failure", r.count("DIFFERENT") == 0 and any(x["area"] == "saved-jobs" and x["level"] == "note" for x in r.rows))
    world.saved = [1, 2]
    world.jobs[0]["title"] = "Renamed in PHP only"
    r = run(ns())
    expect("a title that differs is DIFFERENT", any(x["level"] == "DIFFERENT" and "title" in x["detail"] for x in r.rows))
    world.jobs[0]["title"] = "Job 1"
    world.net_jobs[0]["status"] = "closed"
    r = run(ns())
    expect("a job that PHP shows publicly but .NET hides is DIFFERENT (and its detail is a 404 on .NET)", any(x["level"] == "DIFFERENT" and x["area"] == "jobs" and "PHP side only" in x["detail"] for x in r.rows))
    world.net_jobs[0]["status"] = "active"

    try:
        fetch(php_url, "POST", "/index.php?action=save-job", {"job_id": 1})
        expect("a write is refused", False)
    except ReadOnlyViolation:
        expect("a write is refused before anything is sent", True)
    try:
        fetch(net_url, "DELETE", "/api/v1/me/saved-jobs/1")
        expect("DELETE is refused", False)
    except ReadOnlyViolation:
        expect("DELETE is refused before anything is sent", True)

    for s in servers:
        s.shutdown()
    try:
        run(argparse.Namespace(php="http://127.0.0.1:9", dotnet=net_url, seeker=None, employer=None, admin=None, sample=5, today="2026-01-01"))
        expect("an unreachable back end is reported", False)
    except Unreachable:
        expect("an unreachable back end is reported as Unreachable (exit 2)", True)

    print(f"selftest: {'FAILED: ' + ', '.join(failures) if failures else 'OK'}")
    return 1 if failures else 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--php", help="origin of the legacy PHP build, e.g. http://127.0.0.1:8081")
    ap.add_argument("--dotnet", help="origin of the .NET API as the browser sees it (the proxy that serves /api/v1), e.g. https://staging.jobhot.example")
    ap.add_argument("--seeker", help="e-mail of a job seeker who has saved jobs, applications and a profile (password in SHADOW_SEEKER_PASSWORD)")
    ap.add_argument("--employer", help="e-mail of an employer (password in SHADOW_EMPLOYER_PASSWORD)")
    ap.add_argument("--admin", help="e-mail of an administrator (password in SHADOW_ADMIN_PASSWORD)")
    ap.add_argument("--sample", type=int, default=25, help="how many job details (and hidden jobs) to fetch one by one (default 25)")
    ap.add_argument("--today", help="YYYY-MM-DD for the deadline rule (default: today)")
    ap.add_argument("--report", help="write every line of the report as JSON to this file")
    ap.add_argument("--verbose", action="store_true", help="also print the notes")
    ap.add_argument("--selftest", action="store_true")
    args = ap.parse_args()
    if args.selftest:
        sys.exit(selftest())
    if not args.php or not args.dotnet:
        ap.error("--php and --dotnet are required")
    try:
        report = run(args)
    except Unreachable as error:
        print(f"shadow-compare: cannot compare: {error}", file=sys.stderr)
        sys.exit(2)
    print_report(report, args.verbose)
    if args.report:
        with open(args.report, "w", encoding="utf8") as out:
            json.dump({"php": args.php, "dotnet": args.dotnet, "summary": {k: report.count(k) for k in ("same", "note", "DIFFERENT")}, "rows": report.rows}, out, ensure_ascii=False, indent=2)
    sys.exit(1 if report.count("DIFFERENT") else 0)


if __name__ == "__main__":
    main()
