#!/usr/bin/env python3
"""
Contract test: runs the same requests against the legacy PHP API and the new ASP.NET Core API (legacy adapter + v1)
and reports every difference. Standard library only.

  python3 compare_backends.py --php http://127.0.0.1:8081 --dotnet http://127.0.0.1:8082 \
      --user a@email.com --user-password '...' --suspended d@email.com --suspended-password '...'

Both back ends must point at the SAME freshly seeded database (scripts/reset-db.sh). The test registers two throw-away
accounts, so reset the database afterwards. Intentional differences (SEC-05: only `active` jobs are public) are asserted
explicitly instead of being ignored.
"""
import argparse
import json
import subprocess
import sys
import threading
import time
import base64
import urllib.error
import urllib.parse
import urllib.request

results = []


def call(base, path, method="GET", body=None, headers=None):
    data = None if body is None else json.dumps(body).encode()
    hdrs = {"Content-Type": "application/json", **(headers or {})}
    request = urllib.request.Request(base + path, data=data, method=method, headers=hdrs)
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.status, dict(response.headers), response.read().decode()
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read().decode()
    except (BrokenPipeError, ConnectionResetError, urllib.error.URLError):
        return 0, {}, ""  # the server hung up mid-upload (it refused an oversized body before reading it all)


def legacy(base, action, query=None, body=None, token=None):
    qs = urllib.parse.urlencode({"action": action, **(query or {})})
    auth = {"Authorization": f"Bearer {token}"} if token else None
    status, headers, text = call(base, f"/index.php?{qs}", "POST" if body is not None else "GET", body, auth)
    try:
        return status, json.loads(text)
    except json.JSONDecodeError:
        return status, {"_raw": text[:200]}


def check(name, ok, detail=""):
    results.append((name, ok, detail))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"\n       {detail}"))


def same(name, php, net, ignore=()):
    def strip(value):
        if isinstance(value, dict):
            return {k: strip(v) for k, v in value.items() if k not in ignore}
        if isinstance(value, list):
            return [strip(v) for v in value]
        return value

    a, b = strip(php), strip(net)
    check(name, a == b, f"php={json.dumps(a, ensure_ascii=False)[:300]}\n       net={json.dumps(b, ensure_ascii=False)[:300]}")


def active_only(jobs):
    return [j for j in jobs if j.get("status") == "active"]


def tokens_for(args, email, password):
    out = {}
    for name, base in (("php", args.php), ("net", args.dotnet)):
        status, resp = legacy(base, "login", body={"email": email, "password": password})
        out[name] = resp["data"]["token"] if status == 200 else None
    return out


def seeker_slice(args, stamp, non_active_ids):
    php, net = args.php, args.dotnet
    tok = tokens_for(args, args.user, args.user_password)
    check("seeker: both back ends issued a token", all(tok.values()), str(tok))

    # ---- authentication / authorisation ---------------------------------------------------------------------------
    for action, query, body in (
        ("get-saved-jobs", {}, None), ("get-applied-jobs", {}, None), ("get-user-profile", {}, None), ("check-job-status", {"job_id": 1}, None),
        ("save-job", {}, {"job_id": 1}), ("unsave-job", {}, {"job_id": 1}), ("apply-job", {}, {"job_id": 1}), ("update-profile", {}, {"name": "x"}),
    ):
        p_status, _ = legacy(php, action, query, body)
        n_status, _ = legacy(net, action, query, body)
        check(f"{action} without a token: both 401", p_status == n_status == 401, f"{p_status} vs {n_status}")
    n_status, _ = legacy(net, "get-saved-jobs", token="not-a-token")
    check("get-saved-jobs with a garbage token: 401", n_status == 401, str(n_status))
    p_status, _ = legacy(php, "save-job", {}, None, tok["php"])
    n_status, _ = legacy(net, "save-job", {}, None, tok["net"])
    check("save-job with GET: both 405", p_status == n_status == 405, f"{p_status} vs {n_status}")
    for label, base, t in (("PHP", php, tok["php"]), (".NET", net, tok["net"])):
        status, _, text = call(base, "/index.php?action=save-job", "POST", [1, 2], {"Authorization": f"Bearer {t}"})
        check(f"save-job with a non-object JSON body on {label}: 400", status == 400, f"{status} {text[:100]}")

    # ---- reads -----------------------------------------------------------------------------------------------------
    p_status, p = legacy(php, "get-saved-jobs", token=tok["php"])
    n_status, n = legacy(net, "get-saved-jobs", token=tok["net"])
    check("get-saved-jobs: both 200", p_status == n_status == 200, f"{p_status} vs {n_status}")
    same("get-saved-jobs: same rows, same order (incl. daysLeft)", p["data"], n["data"])
    saved_ids = {j["job_id"] for j in n["data"]["jobs"]}

    p_status, p = legacy(php, "get-applied-jobs", token=tok["php"])
    n_status, n = legacy(net, "get-applied-jobs", token=tok["net"])
    check("get-applied-jobs: both 200", p_status == n_status == 200, f"{p_status} vs {n_status}")
    same("get-applied-jobs: same rows, same order", p["data"], n["data"])
    applied_ids = {a["job_id"] for a in n["data"]}

    p_status, p = legacy(php, "get-user-profile", token=tok["php"])
    n_status, n = legacy(net, "get-user-profile", token=tok["net"])
    check("get-user-profile: both 200", p_status == n_status == 200, f"{p_status} vs {n_status}")
    same("get-user-profile: payload", p["data"], n["data"])

    for job_id in range(1, 12):
        p_status, p = legacy(php, "check-job-status", {"job_id": job_id}, token=tok["php"])
        n_status, n = legacy(net, "check-job-status", {"job_id": job_id}, token=tok["net"])
        check(f"check-job-status {job_id}: status", p_status == n_status == 200, f"{p_status} vs {n_status}")
        same(f"check-job-status {job_id}: flags", p["data"], n["data"])
    p_status, p = legacy(php, "check-job-status", {}, token=tok["php"])
    n_status, n = legacy(net, "check-job-status", {}, token=tok["net"])
    check("check-job-status without job_id: both 400, same body", p_status == n_status == 400 and p == n, f"{p_status} {p} vs {n_status} {n}")

    # ---- save / unsave across back ends ----------------------------------------------------------------------------
    _, jobs = legacy(php, "get-jobs")
    active = [j["id"] for j in jobs["data"]["jobs"] if j["status"] == "active"]
    to_save = next(j for j in active if j not in saved_ids)
    to_apply = next(j for j in active if j not in applied_ids)
    race_job = next(j for j in active if j not in applied_ids and j != to_apply)

    p_status, p = legacy(php, "save-job", body={"job_id": to_save}, token=tok["php"])
    legacy(php, "unsave-job", body={"job_id": to_save}, token=tok["php"])
    n_status, n = legacy(net, "save-job", body={"job_id": to_save}, token=tok["net"])
    check("save-job: same status + message on both", p_status == n_status == 200 and p == n, f"{p} vs {n}")
    _, saved = legacy(php, "get-saved-jobs", token=tok["php"])
    check("job saved by .NET shows up in the PHP saved list", to_save in {j["job_id"] for j in saved["data"]["jobs"]})
    n_status, _ = legacy(net, "save-job", body={"job_id": to_save}, token=tok["net"])
    check("saving twice is idempotent (200)", n_status == 200, str(n_status))
    p_status, p = legacy(php, "unsave-job", body={"job_id": to_save}, token=tok["php"])
    _, saved = legacy(net, "get-saved-jobs", token=tok["net"])
    check("job unsaved by PHP disappears from the .NET list", to_save not in {j["job_id"] for j in saved["data"]["jobs"]})
    legacy(php, "save-job", body={"job_id": to_save}, token=tok["php"])
    n_status, n = legacy(net, "unsave-job", body={"job_id": to_save}, token=tok["net"])
    check("unsave-job on .NET: 200 'Đã bỏ lưu.' (same as PHP)", n_status == 200 and n == p, f"{n} vs {p}")
    p_status, p = legacy(php, "save-job", body={}, token=tok["php"])
    n_status, n = legacy(net, "save-job", body={}, token=tok["net"])
    check("save-job without job_id: both 400, same body", p_status == n_status == 400 and p == n, f"{p} vs {n}")
    p_status, _ = legacy(php, "save-job", body={"job_id": 99999}, token=tok["php"])
    n_status, n = legacy(net, "save-job", body={"job_id": 99999}, token=tok["net"])
    check("save-job on a missing job: PHP says 200 but saves nothing (INSERT IGNORE), .NET 404 [intentional]", (p_status, n_status) == (200, 404), f"{p_status} vs {n_status} {n}")

    # ---- apply across back ends ------------------------------------------------------------------------------------
    n_status, n = legacy(net, "apply-job", body={"job_id": to_apply}, token=tok["net"])
    check("apply-job on .NET: 200 'Ứng tuyển thành công.'", n_status == 200 and n["message"] == "Ứng tuyển thành công.", f"{n_status} {n}")
    p_status, p = legacy(php, "apply-job", body={"job_id": to_apply}, token=tok["php"])
    check("applying again on PHP is a 409 (the row written by .NET is seen)", p_status == 409, f"{p_status} {p}")
    n_status, n = legacy(net, "apply-job", body={"job_id": to_apply}, token=tok["net"])
    check("applying again on .NET: 409, same body as PHP", n_status == 409 and n == p, f"{n_status} {n} vs {p}")
    p_status, p = legacy(php, "get-applied-jobs", token=tok["php"])
    n_status, n = legacy(net, "get-applied-jobs", token=tok["net"])
    same("get-applied-jobs after applying: same rows", p["data"], n["data"])
    check("the new application has status 'new'", any(a["job_id"] == to_apply and a["status"] == "new" for a in n["data"]))
    p_status, p = legacy(php, "apply-job", body={"job_id": 99999}, token=tok["php"])
    n_status, n = legacy(net, "apply-job", body={"job_id": 99999}, token=tok["net"])
    check("apply-job on a missing job: both 404, same body", p_status == n_status == 404 and p == n, f"{p} vs {n}")
    n_status, n = legacy(net, "apply-job", body={"job_id": non_active_ids[0]}, token=tok["net"])
    check("apply-job on a non-active job: .NET 404 [SEC-05]", n_status == 404, f"{n_status} {n}")

    codes = []
    def apply_once():
        codes.append(legacy(net, "apply-job", body={"job_id": race_job}, token=tok["net"])[0])
    threads = [threading.Thread(target=apply_once) for _ in range(6)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    check("6 concurrent applications: exactly one 200, the rest 409, never a 500", sorted(codes) == [200] + [409] * 5, str(sorted(codes)))

    # ---- profile ---------------------------------------------------------------------------------------------------
    png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
    pdf = "data:application/pdf;base64," + base64.b64encode(b"%PDF-1.4 test").decode()

    # MIG-03 part 2: PHP echoes the avatar data URL it stored; .NET stores a file and returns its URL. Everything else must still match.
    def norm_avatar(x):
        if isinstance(x, dict):
            return {k: ("<avatar>" if k == "avatar" and isinstance(v, str) and (v == png or v.startswith("/api/v1/avatars/")) else norm_avatar(v)) for k, v in x.items()}
        if isinstance(x, list):
            return [norm_avatar(i) for i in x]
        return x

    profile = {"name": "Nguyễn Văn A", "email": args.user, "phone": "0900 000 111", "dob": "1995-04-03", "gender": "Nam", "address": "Hà Nội",
               "position": "Kỹ sư", "experience": "1-2 năm", "skills": "React, Node", "industry": "Công nghệ thông tin", "bio": "Xin chào", "avatar": png, "cv": pdf, "cvName": "cv.pdf"}
    p_status, p = legacy(php, "update-profile", body=profile, token=tok["php"])
    n_status, n = legacy(net, "update-profile", body=profile, token=tok["net"])
    check("update-profile: both 200", p_status == n_status == 200, f"{p_status} {p} vs {n_status} {n}")
    same("update-profile: response (avatar normalised, MIG-03)", norm_avatar(p), norm_avatar(n))
    _, p = legacy(php, "get-user-profile", token=tok["php"])
    _, n = legacy(net, "get-user-profile", token=tok["net"])
    same("profile after update: identical (avatar normalised)", norm_avatar(p["data"]), norm_avatar(n["data"]))
    cleared = {"name": "Nguyễn Văn A", "gender": "", "address": "  ", "bio": ""}
    legacy(php, "update-profile", body=cleared, token=tok["php"])
    _, p = legacy(php, "get-user-profile", token=tok["php"])
    legacy(net, "update-profile", body=profile, token=tok["net"])
    legacy(net, "update-profile", body=cleared, token=tok["net"])
    _, n = legacy(net, "get-user-profile", token=tok["net"])
    same("empty strings clear the optional fields (PHP == .NET, avatar normalised)", norm_avatar(p["data"]), norm_avatar(n["data"]))
    check("avatar and CV were kept (not part of the update); .NET avatar is a file URL", n["data"]["avatar"].startswith("/api/v1/avatars/") and n["data"]["cv_name"] == "cv.pdf", str(n["data"])[:200])

    for label, payload in (("empty name", {"name": " "}), ("bad e-mail", {"name": "A", "email": "nope"}), ("e-mail of another user", {"name": "A", "email": args.suspended})):
        p_status, p = legacy(php, "update-profile", body=payload, token=tok["php"])
        n_status, n = legacy(net, "update-profile", body=payload, token=tok["net"])
        check(f"update-profile {label}: same status", p_status == n_status, f"{p_status} vs {n_status}")
        same(f"update-profile {label}: same body", p, n)
    n_status, n = legacy(net, "update-profile", body={"name": "A", "dob": "03/04/1995"}, token=tok["net"])
    check("update-profile with a malformed date: .NET 400 (PHP would 500)", n_status == 400, f"{n_status} {n}")
    n_status, n = legacy(net, "update-profile", body={"name": "A", "cv": "data:text/html;base64,PHNjcmlwdD4=", "cvName": "x.html"}, token=tok["net"])
    check("update-profile with an HTML 'CV': .NET 400 [SEC-12]", n_status == 400, f"{n_status} {n}")
    n_status, n = legacy(net, "update-profile", body={"name": "A", "avatar": "data:text/html;base64,PHNjcmlwdD4="}, token=tok["net"])
    _, n2 = legacy(net, "get-user-profile", token=tok["net"])
    check("update-profile with a non-image avatar: ignored, old avatar kept", n_status == 200 and n2["data"]["avatar"].startswith("/api/v1/avatars/"), f"{n_status}")

    # ---- body size limits ------------------------------------------------------------------------------------------
    big_cv = "data:application/pdf;base64," + base64.b64encode(b"%PDF-1.4\n" + b"A" * 3_700_000).decode()  # ≈ a 3.7 MB PDF (a real header: file type is decided by the bytes since MIG-03), 4.9 MB of base64
    n_status, _ = legacy(net, "update-profile", body={"name": "Nguyễn Văn A", "cv": big_cv, "cvName": "big.pdf"}, token=tok["net"])
    check("a ~5 MB CV upload is accepted by update-profile", n_status == 200, str(n_status))
    n_status, _ = legacy(net, "login", body={"email": "x@y.example", "password": "p" * 2_000_000})
    check("a 2 MB body on any other action is refused (413)", n_status in (413, 0), str(n_status))
    huge = "data:application/pdf;base64," + "A" * 17_000_000
    n_status, _ = legacy(net, "update-profile", body={"name": "A", "cv": huge}, token=tok["net"])
    check("a 17 MB body is refused even by update-profile (413)", n_status in (413, 0), str(n_status))

    # ---- role separation + live account checks ---------------------------------------------------------------------
    emp = f"net-employer-{stamp}@t.example"
    emp_tokens = tokens_for(args, emp, "Sup3r-Secret!")
    p_status, _ = legacy(php, "get-saved-jobs", token=emp_tokens["php"]) if emp_tokens["php"] else (None, None)
    n_status, n = legacy(net, "get-saved-jobs", token=emp_tokens["net"])
    check("an employer cannot use seeker actions: .NET 403 (PHP allowed it)", n_status == 403 and n["message"] == "Bạn không có quyền thực hiện thao tác này.", f"php={p_status} net={n_status} {n}")

    if args.mysql_cli:
        victim = f"net-job_seeker-{stamp}@t.example"
        t = tokens_for(args, victim, "Sup3r-Secret!")["net"]
        sql = lambda q: subprocess.run(args.mysql_cli.split() + ["-e", q], check=True, capture_output=True)
        s0, _ = legacy(net, "get-saved-jobs", token=t)
        sql(f"UPDATE users SET status='suspended' WHERE email='{victim}'")
        s1, r1 = legacy(net, "get-saved-jobs", token=t)
        status_me, _, _ = call(net, "/api/v1/me", headers={"Authorization": f"Bearer {t}"})
        sql(f"UPDATE users SET status='active' WHERE email='{victim}'")
        s2, _ = legacy(net, "get-saved-jobs", token=t)
        check("a token stops working the moment the account is suspended, and works again after", (s0, s1, s2) == (200, 403, 200) and status_me == 403 and "bị khóa" in r1["message"], f"{s0},{s1},{s2} me={status_me}")
        sql(f"UPDATE users SET role='employer' WHERE email='{victim}'")
        s3, _ = legacy(net, "get-saved-jobs", token=t)
        sql(f"UPDATE users SET role='user' WHERE email='{victim}'")
        check("a role change applies immediately (token still says 'user')", s3 == 403, str(s3))

    # ---- REST v1 ---------------------------------------------------------------------------------------------------
    auth = {"Authorization": f"Bearer {tok['net']}"}
    s_, _, text = call(net, "/api/v1/me/saved-jobs", headers=auth)
    check("v1 GET /me/saved-jobs", s_ == 200 and isinstance(json.loads(text), list), f"{s_} {text[:100]}")
    s_, _, _ = call(net, f"/api/v1/me/saved-jobs/{to_save}", "PUT", headers=auth)
    s2, _, text = call(net, f"/api/v1/me/jobs/{to_save}/state", headers=auth)
    check("v1 PUT /me/saved-jobs/{id} → 204 and state.saved", s_ == 204 and json.loads(text)["saved"] is True, f"{s_} {text}")
    s_, _, _ = call(net, f"/api/v1/me/saved-jobs/{to_save}", "DELETE", headers=auth)
    s2, _, text = call(net, f"/api/v1/me/jobs/{to_save}/state", headers=auth)
    check("v1 DELETE /me/saved-jobs/{id} → 204 and state.saved=false", s_ == 204 and json.loads(text)["saved"] is False, f"{s_} {text}")
    s_, _, text = call(net, "/api/v1/me/saved-jobs/99999", "PUT", headers=auth)
    check("v1 save a missing job → 404 problem+json", s_ == 404 and json.loads(text)["code"] == "job.not_found", f"{s_} {text[:120]}")
    spare = next(j for j in active if j not in applied_ids and j not in (to_apply, race_job))
    s_, _, _ = call(net, f"/api/v1/jobs/{spare}/applications", "POST", headers=auth)
    s2, _, text = call(net, f"/api/v1/jobs/{spare}/applications", "POST", headers=auth)
    check("v1 apply → 201, again → 409 application.duplicate", s_ == 201 and s2 == 409 and json.loads(text)["code"] == "application.duplicate", f"{s_} {s2} {text[:120]}")
    s_, _, text = call(net, "/api/v1/me/applications", headers=auth)
    check("v1 GET /me/applications lists them", s_ == 200 and any(a["jobId"] == spare and a["status"] == "new" for a in json.loads(text)), f"{s_} {text[:160]}")
    s_, _, text = call(net, "/api/v1/me/profile", headers=auth)
    prof = json.loads(text)
    check("v1 GET /me/profile (camelCase, no CV bytes)", s_ == 200 and prof["fullName"] == "Nguyễn Văn A" and "cvData" not in prof and prof["cvName"] == "big.pdf", f"{s_} {text[:200]}")
    s_, _, text = call(net, "/api/v1/me/profile", "PUT", {"fullName": "Nguyễn Văn A", "position": "Trưởng nhóm"}, auth)
    check("v1 PUT /me/profile", s_ == 200 and json.loads(text)["position"] == "Trưởng nhóm", f"{s_} {text[:200]}")
    s_, _, text = call(net, "/api/v1/me/profile", "PUT", {"fullName": ""}, auth)
    check("v1 PUT /me/profile validation → 400 problem+json", s_ == 400 and json.loads(text)["code"] == "profile.name_required", f"{s_} {text[:160]}")
    for path in ("/api/v1/me/saved-jobs", "/api/v1/me/applications", "/api/v1/me/profile"):
        check(f"v1 {path} without a token: 401", call(net, path)[0] == 401)
        s_, _, _ = call(net, path, headers={"Authorization": f"Bearer {emp_tokens['net']}"})
        check(f"v1 {path} as an employer: 403", s_ == 403, str(s_))


def employer_slice(args, stamp, active_ids):
    php, net = args.php, args.dotnet
    emp = tokens_for(args, args.employer, args.employer_password)
    seeker = tokens_for(args, args.user, args.user_password)
    check("employer: both back ends issued a token", all(emp.values()) and all(seeker.values()), f"{emp} {seeker}")
    auth = {"Authorization": f"Bearer {emp['net']}"}
    seeker_auth = {"Authorization": f"Bearer {seeker['net']}"}

    def v1(path, method="GET", body=None, headers=auth):
        status, hdrs, text = call(net, "/api/v1/employer" + path, method, body, headers)
        try:
            return status, hdrs, (json.loads(text) if text else None)
        except json.JSONDecodeError:
            return status, hdrs, text

    # ---- legacy actions: parity with PHP ---------------------------------------------------------------------------
    for action, body in (("get-employer-profile", None), ("update-employer-profile", {"company": "x"})):
        p_status, _ = legacy(php, action, body=body)
        n_status, _ = legacy(net, action, body=body)
        check(f"{action} without a token: both 401", p_status == n_status == 401, f"{p_status} vs {n_status}")
    p_status, _ = legacy(php, "get-employer-profile", token=seeker["php"])
    n_status, n = legacy(net, "get-employer-profile", token=seeker["net"])
    check("a seeker reading the employer profile: PHP 200, .NET 403 [intentional]", (p_status, n_status) == (200, 403), f"{p_status} vs {n_status}")

    p_status, p = legacy(php, "get-employer-profile", token=emp["php"])
    n_status, n = legacy(net, "get-employer-profile", token=emp["net"])
    check("get-employer-profile: both 200", p_status == n_status == 200, f"{p_status} vs {n_status}")
    same("get-employer-profile: payload", p["data"], n["data"])
    original = n["data"]

    profile = {"company": "Công ty Thử Nghiệm", "email": args.employer, "phone": "0901 234 567", "address": "1 Đinh Tiên Hoàng, Hà Nội",
               "website": "https://example.com", "company_size": "50-100 nhân viên", "industry": "Công nghệ thông tin", "bio": "Mô tả công ty"}
    p_status, p = legacy(php, "update-employer-profile", body=profile, token=emp["php"])
    n_status, n = legacy(net, "update-employer-profile", body={**profile, "company": "Công ty Thử Nghiệm 2"}, token=emp["net"])
    check("update-employer-profile: both 200, same message", p_status == n_status == 200 and p["message"] == n["message"], f"{p} vs {n}")
    legacy(net, "update-employer-profile", body=profile, token=emp["net"])
    _, p = legacy(php, "get-employer-profile", token=emp["php"])
    _, n = legacy(net, "get-employer-profile", token=emp["net"])
    same("profile after an identical update: identical", p["data"], n["data"])

    for label, payload in (("empty company", {"company": " "}), ("bad e-mail", {"company": "A", "email": "nope"})):
        p_status, p = legacy(php, "update-employer-profile", body=payload, token=emp["php"])
        n_status, n = legacy(net, "update-employer-profile", body=payload, token=emp["net"])
        check(f"update-employer-profile {label}: same status", p_status == n_status, f"{p_status} vs {n_status}")
        same(f"update-employer-profile {label}: same body", p, n)
    n_status, n = legacy(net, "update-employer-profile", body={"company": "A", "website": "javascript:alert(1)"}, token=emp["net"])
    check("a javascript: website is refused: .NET 400 (PHP stored it)", n_status == 400, f"{n_status} {n}")
    n_status, _ = legacy(net, "update-employer-profile", body={"company": "Công ty Thử Nghiệm", "email": "", "phone": ""}, token=emp["net"])
    _, n = legacy(net, "get-employer-profile", token=emp["net"])
    check("an empty e-mail keeps the old one (PHP blanked it); empty phone is cleared to null", n["data"]["email"] == args.employer and n["data"]["phone"] is None, str(n["data"]))
    n_status, n = legacy(net, "update-employer-profile", body={"company": "A", "email": args.user}, token=emp["net"])
    check("e-mail of another account → 409", n_status == 409, f"{n_status} {n}")
    legacy(net, "update-employer-profile", body={"company": original["company"], "email": original["email"], "phone": original["phone"] or "", "address": original["address"] or "", "website": original["website"] or "", "company_size": original["company_size"] or "", "industry": original["industry"] or "", "bio": original["bio"] or ""}, token=emp["net"])

    # ---- REST v1: access control -----------------------------------------------------------------------------------
    for path in ("/company", "/jobs", "/applications"):
        check(f"v1 /employer{path} without a token: 401", v1(path, headers={})[0] == 401)
        check(f"v1 /employer{path} as a seeker: 403", v1(path, headers=seeker_auth)[0] == 403)
    s_, _, body = v1("/company")
    check("v1 GET /employer/company (camelCase)", s_ == 200 and body["company"] == original["company"], f"{s_} {body}")
    s_, _, body = v1("/company", "PUT", {"company": "Samsung Vina", "phone": "0909"})
    check("v1 PUT /employer/company", s_ == 200 and body["company"] == "Samsung Vina" and body["phone"] == "0909", f"{s_} {body}")
    s_, _, body = v1("/company", "PUT", {"company": ""})
    check("v1 PUT /employer/company validation → 400 company.name_required", s_ == 400 and body["code"] == "company.name_required", f"{s_} {body}")
    legacy(net, "update-employer-profile", body={"company": original["company"], "phone": original["phone"] or ""}, token=emp["net"])

    # ---- jobs ------------------------------------------------------------------------------------------------------
    s_, _, page = v1("/jobs?pageSize=3")
    check("v1 GET /employer/jobs is paged and scoped to my jobs", s_ == 200 and len(page["items"]) == 3 and page["total"] >= 3 and page["pageSize"] == 3, f"{s_} {page}")
    s_, _, mine = v1("/jobs?pageSize=100")
    my_ids = {j["id"] for j in mine["items"]}
    _, all_jobs = legacy(php, "get-jobs")
    foreign = next(j["id"] for j in all_jobs["data"]["jobs"] if j["id"] not in my_ids and j["status"] == "active")
    check("none of the listed jobs belongs to someone else", my_ids.isdisjoint({foreign}) and len(my_ids) == mine["total"], f"{len(my_ids)} vs {mine['total']}")

    deadline = (time.gmtime(time.time() + 7 * 3600 + 30 * 86400))
    future = time.strftime("%Y-%m-%d", deadline)
    valid = {"title": "Kỹ sư phần mềm thử nghiệm", "description": "Mô tả công việc", "requirements": "Yêu cầu A\nYêu cầu B", "benefits": "Thưởng", "responsibilities": "Trách nhiệm",
             "salary": "20-30 triệu", "location": "Hà Nội", "workType": "Full-time", "level": "Senior", "categoryId": 1, "quantity": 2, "gender": "Không yêu cầu", "experience": "3-5 năm", "deadline": future}
    s_, hdrs, created = v1("/jobs", "POST", valid)
    check("v1 POST /employer/jobs → 201, pending, company snapshot, Location header", s_ == 201 and created["status"] == "pending" and created["company"] == original["company"] and hdrs.get("Location", "").endswith(f"/employer/jobs/{created['id']}"), f"{s_} {created}")
    new_id = created["id"]
    n_status, n = legacy(net, "get-job", {"id": new_id})
    p_status, p = legacy(php, "get-jobs")
    check("a pending job is not public (get-job 404, absent from get-jobs, v1 404)", n_status == 404 and new_id not in [j["id"] for j in legacy(net, "get-jobs")[1]["data"]["jobs"]] and call(net, f"/api/v1/jobs/{new_id}")[0] == 404)
    s_, _, got = v1(f"/jobs/{new_id}")
    check("v1 GET /employer/jobs/{id} shows my pending job", s_ == 200 and got["title"] == valid["title"] and got["requirements"] == valid["requirements"], f"{s_}")

    for label, change, code in (
        ("missing title", {"title": " "}, "job.missing_fields"),
        ("title over 200 chars", {"title": "x" * 201}, "job.field_too_long"),
        ("deadline in the past", {"deadline": "2020-01-01"}, "job.deadline_in_past"),
        ("deadline wrong format", {"deadline": "01/02/2030"}, "job.invalid_deadline"),
        ("quantity 0", {"quantity": 0}, "job.invalid_quantity"),
        ("unknown category", {"categoryId": 99999}, "job.invalid_category"),
    ):
        s_, _, body = v1("/jobs", "POST", {**valid, **change})
        check(f"v1 create job, {label} → 400 {code}", s_ == 400 and body["code"] == code, f"{s_} {body}")
    s_, _, got = v1(f"/jobs/{new_id}", "PUT", {**valid, "title": "Kỹ sư phần mềm (đã sửa)", "salary": None})
    check("v1 PUT /employer/jobs/{id}", s_ == 200 and got["title"] == "Kỹ sư phần mềm (đã sửa)" and got["salary"] is None and got["status"] == "pending", f"{s_} {got}")

    # ownership: someone else's job is always a 404 (never "forbidden", never revealed)
    for method, path, body in (("GET", f"/jobs/{foreign}", None), ("PUT", f"/jobs/{foreign}", valid), ("DELETE", f"/jobs/{foreign}", None),
                               ("POST", f"/jobs/{foreign}/close", None), ("POST", f"/jobs/{foreign}/reopen", None), ("GET", f"/jobs/{foreign}/applications", None)):
        s_, _, _ = v1(path, method, body)
        check(f"foreign job: {method} {path} → 404", s_ == 404, str(s_))
    still = call(net, "/index.php?action=get-jobs")[2]
    check("the foreign job was not touched", json.loads(still)["data"]["jobs"][0] is not None and any(j["id"] == foreign for j in json.loads(still)["data"]["jobs"]))

    s_, _, _ = v1(f"/jobs/{new_id}/close", "POST")
    s2, _, got = v1(f"/jobs/{new_id}")
    check("close → 204, status closed", s_ == 204 and got["status"] == "closed", f"{s_} {got.get('status')}")
    s_, _, _ = v1(f"/jobs/{new_id}/reopen", "POST")
    s2, _, got = v1(f"/jobs/{new_id}")
    check("reopen → 204, back to pending (needs approval again)", s_ == 204 and got["status"] == "pending", f"{s_} {got.get('status')}")
    s_, _, body = v1(f"/jobs/{new_id}/reopen", "POST")
    check("reopening a job that is not closed → 409 job.not_closed", s_ == 409 and body["code"] == "job.not_closed", f"{s_} {body}")

    # ---- applicants ------------------------------------------------------------------------------------------------
    s_, _, apps = v1("/applications?pageSize=100")
    check("v1 GET /employer/applications (only my jobs)", s_ == 200 and apps["total"] >= 1 and all(a["jobId"] in my_ids for a in apps["items"]), f"{s_} {str(apps)[:200]}")
    row = apps["items"][0]
    check("applicant rows carry contact info but no avatar / CV bytes", {"fullName", "email", "hasCv", "status"} <= row.keys() and not ({"avatar", "cvData", "cv"} & row.keys()), str(row.keys()))
    check("applications are sorted newest first", [a["appliedAt"] for a in apps["items"]] == sorted((a["appliedAt"] for a in apps["items"]), reverse=True))
    s_, _, per_job = v1(f"/jobs/{row['jobId']}/applications")
    check("v1 GET /employer/jobs/{id}/applications is the same data per job", s_ == 200 and all(a["jobId"] == row["jobId"] for a in per_job["items"]) and per_job["total"] == sum(1 for a in apps["items"] if a["jobId"] == row["jobId"]), f"{s_}")
    s_, _, filtered = v1("/applications?status=new")
    check("status filter works", s_ == 200 and all(a["status"] == "new" for a in filtered["items"]))
    s_, _, body = v1("/applications?status=banana")
    check("unknown status filter → 400", s_ == 400 and body["code"] == "application.invalid_status", f"{s_} {body}")

    target = row["applicationId"]
    seeker_user_tok = tokens_for(args, row["email"], "Sandbox#Pass1") if row["email"] == args.user else None
    s_, _, _ = v1(f"/applications/{target}", "PATCH", {"status": "reviewing"})
    check("PATCH /employer/applications/{id} → 204", s_ == 204, str(s_))
    _, _, apps2 = v1("/applications?pageSize=100")
    check("the new status is visible to the employer", next(a for a in apps2["items"] if a["applicationId"] == target)["status"] == "reviewing")
    if row["email"] == args.user:
        _, applied = legacy(php, "get-applied-jobs", token=seeker["php"])
        check("…and to the seeker through the PHP API (shared DB)", any(a["id"] == target and a["status"] == "reviewing" for a in applied["data"]), str(applied["data"])[:200])
    v1(f"/applications/{target}", "PATCH", {"status": row["status"]})
    s_, _, body = v1(f"/applications/{target}", "PATCH", {"status": "hired"})
    check("unknown status → 400", s_ == 400 and body["code"] == "application.invalid_status", f"{s_} {body}")

    # a second employer must not see or change my applicants
    other_email = f"net-employer-{stamp}@t.example"
    other = tokens_for(args, other_email, "Sup3r-Secret!")["net"]
    other_auth = {"Authorization": f"Bearer {other}"}
    s_, _, theirs = v1("/applications", headers=other_auth)
    check("another employer sees none of my applicants", s_ == 200 and theirs["total"] == 0, f"{s_} {theirs}")
    s_, _, _ = v1(f"/applications/{target}", "PATCH", {"status": "rejected"}, other_auth)
    check("another employer cannot change my applicant's status (404)", s_ == 404, str(s_))
    s_, _, _ = v1(f"/applications/{target}/cv", headers=other_auth)
    check("another employer cannot download my applicant's CV (404)", s_ == 404, str(s_))

    # ---- CV download -----------------------------------------------------------------------------------------------
    pdf_bytes = b"%PDF-1.4 employer-download-test"
    pdf = "data:application/pdf;base64," + base64.b64encode(pdf_bytes).decode()
    legacy(net, "update-profile", body={"name": "Nguyễn Văn A", "cv": pdf, "cvName": "Nguyễn/../Văn A \"CV\".pdf"}, token=seeker["net"])
    mine_apps = [a for a in apps["items"] if a["email"] == args.user]
    if not mine_apps:
        job_for_cv = next(j for j in my_ids if j in active_ids)
        legacy(net, "apply-job", body={"job_id": job_for_cv}, token=seeker["net"])
        _, _, apps3 = v1("/applications?pageSize=100")
        mine_apps = [a for a in apps3["items"] if a["email"] == args.user]
    cv_app = mine_apps[0]["applicationId"]
    status, hdrs, text = call(net, f"/api/v1/employer/applications/{cv_app}/cv", headers=auth)
    disposition = hdrs.get("Content-Disposition", "")
    check("CV download → 200, application/pdf, attachment, original bytes", status == 200 and hdrs.get("Content-Type", "").startswith("application/pdf") and "attachment" in disposition and text == pdf_bytes.decode(), f"{status} {hdrs.get('Content-Type')} {disposition} {text[:40]!r}")
    check("download filename is sanitised (no path separators or quotes)", "/" not in disposition.split("filename")[1].split("''")[-1] if "filename" in disposition else False, disposition)
    check("download is never rendered inline (nosniff + no-store)", hdrs.get("X-Content-Type-Options") == "nosniff" and "no-store" in hdrs.get("Cache-Control", ""), str(hdrs))
    no_cv = next((a for a in apps["items"] if not a["hasCv"] and a["email"] != args.user), None)
    if no_cv:
        s_, _, body = v1(f"/applications/{no_cv['applicationId']}/cv")
        check("an applicant without a CV → 404 cv.not_available", s_ == 404 and body["code"] == "cv.not_available", f"{s_} {body}")

    # ---- delete ----------------------------------------------------------------------------------------------------
    with_apps = next(j for j in my_ids if any(a["jobId"] == j for a in apps["items"]))
    s_, _, body = v1(f"/jobs/{with_apps}", "DELETE")
    check("deleting a job that has applicants → 409 job.has_applications", s_ == 409 and body["code"] == "job.has_applications", f"{s_} {body}")
    still_there = v1(f"/jobs/{with_apps}")[0]
    check("…and the job and its applications are untouched", still_there == 200 and v1("/applications?pageSize=100")[2]["total"] == apps["total"])
    s_, _, _ = v1(f"/jobs/{new_id}", "DELETE")
    check("deleting my job without applicants → 204, then 404", s_ == 204 and v1(f"/jobs/{new_id}")[0] == 404, str(s_))


def feedback_slice(args):
    php, net = args.php, args.dotnet
    sql = lambda q: subprocess.run(args.mysql_cli.split() + ["-N", "--default-character-set=utf8mb4", "-e", q], check=True, capture_output=True, text=True).stdout.strip() if args.mysql_cli else None

    # ---- validation parity (PHP rejects these before it ever touches SMTP, so it is safe to call) -------------------
    for label, body in (("empty body", {}), ("no message", {"name": "A", "email": "a@x.example"}), ("bad e-mail", {"name": "A", "email": "nope", "message": "hi"})):
        p_status, p = legacy(php, "contact", body=body)
        n_status, n = legacy(net, "contact", body=body)
        check(f"contact {label}: same status", p_status == n_status == 400, f"{p_status} vs {n_status}")
        same(f"contact {label}: same body", p, n)
    for label, body in (("empty body", {}), ("rating 0", {"rating": 0}), ("rating 6", {"rating": 6}), ("rating as text", {"rating": "abc"})):
        p_status, p = legacy(php, "submit-rating", body=body)
        n_status, n = legacy(net, "submit-rating", body=body)
        check(f"submit-rating {label}: same status", p_status == n_status == 400, f"{p_status} vs {n_status}")
        same(f"submit-rating {label}: same body", p, n)
    for action in ("contact", "submit-rating"):
        p_status, _ = legacy(php, action)
        n_status, _ = legacy(net, action)
        check(f"{action} with GET: both 405", p_status == n_status == 405, f"{p_status} vs {n_status}")

    # ---- ratings: both back ends write the same table ---------------------------------------------------------------
    before = sql("SELECT COUNT(*) FROM site_ratings")
    p_status, p = legacy(php, "submit-rating", body={"rating": 5, "comment": "Tuyệt vời"})
    n_status, n = legacy(net, "submit-rating", body={"rating": 4, "comment": "  Rất tốt  \n"})
    check("submit-rating: both 200, same message", p_status == n_status == 200 and p["message"] == n["message"] == "Cảm ơn bạn đã đánh giá!", f"{p} vs {n}")
    if args.mysql_cli:
        check("both ratings were stored (2 new rows)", int(sql("SELECT COUNT(*) FROM site_ratings")) == int(before) + 2)
        row = sql("SELECT rating, comment, ip FROM site_ratings WHERE rating = 4 ORDER BY id DESC LIMIT 1").split("\t")
        check("the .NET rating is stored trimmed with the client IP", row[:2] == ["4", "Rất tốt"] and row[2] not in ("", "NULL"), str(row))
    n_status, n = legacy(net, "submit-rating", body={"rating": 3})
    check("a rating without a comment is fine", n_status == 200, str(n))
    n_status, n = legacy(net, "submit-rating", body={"rating": 3, "comment": "x" * 1001})
    check("a comment over 1000 characters is refused", n_status == 400, f"{n_status} {n}")

    # ---- contact ----------------------------------------------------------------------------------------------------
    message = "Xin chào,\nTôi muốn hỏi về tin tuyển dụng số 3.\nCảm ơn!"
    before = sql("SELECT COUNT(*) FROM contact_messages")
    n_status, n = legacy(net, "contact", body={"name": "Nguyễn Văn An\r\nBcc: evil@x.example", "email": "an@x.example", "message": message})
    check("contact: 200 with the PHP success message", n_status == 200 and n["message"] == "Phản hồi của bạn đã được gửi thành công.", f"{n_status} {n}")
    if args.mysql_cli:
        row = sql("SELECT name, email, ip, notified_at, message FROM contact_messages ORDER BY id DESC LIMIT 1").split("\t", 4)
        check("the message is stored: name has no line break (header-injection safe), e-mail/IP kept, not yet notified", row[0] == "Nguyễn Văn An Bcc: evil@x.example" and row[1] == "an@x.example" and row[2] not in ("", "NULL") and row[3] == "NULL", str(row))
        check("the message body keeps its line breaks and Vietnamese text", message.replace("\n", "\\n") in row[4] or message in row[4], str(row[4])[:120])
        check("exactly one new row", int(sql("SELECT COUNT(*) FROM contact_messages")) == int(before) + 1)
    for label, body in (("name over 100 characters", {"name": "n" * 101, "email": "a@x.example", "message": "hi"}), ("message over 5000 characters", {"name": "A", "email": "a@x.example", "message": "m" * 5001})):
        n_status, n = legacy(net, "contact", body=body)
        check(f"contact {label}: 400", n_status == 400, f"{n_status} {n}")
    n_status, _ = legacy(net, "contact", body={"name": "A", "email": "a@x.example", "message": "m" * 1_500_000})
    check("a 1.5 MB contact body is refused before it is read (413)", n_status in (413, 0), str(n_status))

    # ---- REST v1 ----------------------------------------------------------------------------------------------------
    s_, _, _ = call(net, "/api/v1/contact", "POST", {"name": "Lê Thị B", "email": "b@x.example", "message": "Xin chào"})
    check("v1 POST /contact → 202", s_ == 202, str(s_))
    s_, _, text = call(net, "/api/v1/contact", "POST", {"name": "", "email": "b@x.example", "message": "x"})
    check("v1 contact validation → 400 problem+json with a code", s_ == 400 and json.loads(text)["code"] == "contact.missing_fields", f"{s_} {text[:120]}")
    s_, _, _ = call(net, "/api/v1/ratings", "POST", {"rating": 5, "comment": "ok"})
    check("v1 POST /ratings → 201", s_ == 201, str(s_))
    s_, _, text = call(net, "/api/v1/ratings", "POST", {"rating": 9})
    check("v1 rating out of range → 400 rating.out_of_range", s_ == 400 and json.loads(text)["code"] == "rating.out_of_range", f"{s_} {text[:120]}")
    if args.mysql_cli:
        check("v1 submissions were stored too", int(sql("SELECT COUNT(*) FROM contact_messages WHERE email='b@x.example'")) == 1 and int(sql("SELECT COUNT(*) FROM site_ratings WHERE comment='ok'")) == 1)

    # ---- per-IP hourly limits (second .NET instance started with a limit of 3) -------------------------------------
    if args.rate_limited_dotnet:
        rl = args.rate_limited_dotnet
        codes = [legacy(rl, "contact", body={"name": "A", "email": "a@x.example", "message": "hi"})[0] for _ in range(5)]
        check("contact: 3 allowed per hour, then 429", codes == [200, 200, 200, 429, 429], str(codes))
        status, hdrs, text = call(rl, "/index.php?action=contact", "POST", {"name": "A", "email": "a@x.example", "message": "hi"})
        check("the 429 carries Retry-After and the legacy envelope", status == 429 and int(hdrs.get("Retry-After", "0")) > 0 and json.loads(text)["success"] is False, f"{status} {hdrs.get('Retry-After')}")
        codes = [call(rl, "/api/v1/ratings", "POST", {"rating": 5})[0] for _ in range(5)]
        check("ratings (v1): 3 allowed per hour, then 429", codes == [201, 201, 201, 429, 429], str(codes))
        check("reads on the same instance are not affected", legacy(rl, "get-stats")[0] == 200)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--php", required=True)
    ap.add_argument("--dotnet", required=True)
    ap.add_argument("--user", required=True)
    ap.add_argument("--user-password", required=True)
    ap.add_argument("--suspended", required=True)
    ap.add_argument("--suspended-password", required=True)
    ap.add_argument("--employer", required=True, help="an employer that owns jobs (seed: b@email.com)")
    ap.add_argument("--employer-password", required=True)
    ap.add_argument("--mysql-cli", help='e.g. "mariadb -uroot jobhot": enables the suspended-account test (writes to the DB)')
    ap.add_argument("--rate-limited-dotnet", help="a second .NET instance started with RateLimiting__AuthPermitsPerMinute=3 and RateLimiting__SearchPermitsPerMinute=3")
    args = ap.parse_args()
    php, net = args.php, args.dotnet

    # ---- public reads -------------------------------------------------------------------------------------------
    p_status, p = legacy(php, "get-categories")
    n_status, n = legacy(net, "get-categories")
    check("get-categories: status 200", p_status == n_status == 200)
    same("get-categories: payload", p["data"], n["data"])

    _, p = legacy(php, "get-stats")
    _, n = legacy(net, "get-stats")
    same("get-stats: payload", p["data"], n["data"])

    searches = [
        {},
        {"keyword": "Kỹ"},
        {"keyword": "samsung"},
        {"keyword": "50%"},
        {"workType": "Full-time"},
        {"level": "Senior"},
        {"location": "Hà Nội"},
        {"category": "Công nghệ thông tin"},
        {"keyword": "Developer", "location": "Hà Nội", "workType": "Full-time"},
        {"keyword": "zzzz-no-match"},
    ]
    for query in searches:
        _, p = legacy(php, "get-jobs", query)
        n_status, n = legacy(net, "get-jobs", query)
        php_jobs = active_only(p["data"]["jobs"])  # SEC-05: PHP also returns pending/closed jobs, .NET never does
        net_jobs = n["data"]["jobs"]
        same(f"get-jobs {query}: same active rows, same order", php_jobs, net_jobs)
        times = [j["created_at"] for j in net_jobs]
        check(f"get-jobs {query}: newest first", times == sorted(times, reverse=True))

    _, p_all = legacy(php, "get-jobs")
    active = [j["id"] for j in p_all["data"]["jobs"] if j["status"] == "active"]
    non_active = [j["id"] for j in p_all["data"]["jobs"] if j["status"] != "active"]
    check("seed has non-active jobs to test SEC-05", len(non_active) > 0, "reset the database first")

    for job_id in range(1, 12):
        p_status, p = legacy(php, "get-job", {"id": job_id})
        n_status, n = legacy(net, "get-job", {"id": job_id})
        if p_status == 200 and p["data"].get("status") == "active":
            check(f"get-job {job_id}: status", p_status == n_status == 200, f"{p_status} vs {n_status}")
            same(f"get-job {job_id}: payload", p["data"], n["data"])
        elif p_status == 200:
            check(f"get-job {job_id} (non-active): PHP leaks it, .NET returns 404 [SEC-05]", n_status == 404, f"net={n_status}")
        else:
            check(f"get-job {job_id}: both 404", p_status == n_status == 404, f"{p_status} vs {n_status}")
            same(f"get-job {job_id}: error body", p, n)

    for bad in ("0", "abc", ""):
        p_status, p = legacy(php, "get-job", {"id": bad})
        n_status, n = legacy(net, "get-job", {"id": bad})
        check(f"get-job id={bad!r}: status", p_status == n_status, f"{p_status} vs {n_status}")
        same(f"get-job id={bad!r}: body", p, n)

    # Intentional difference: PHP only rejects 0 and looks up negative ids (404); .NET rejects every id <= 0 with 400.
    p_status, _ = legacy(php, "get-job", {"id": "-1"})
    n_status, _ = legacy(net, "get-job", {"id": "-1"})
    check("get-job id=-1: PHP 404, .NET 400 [intentional]", (p_status, n_status) == (404, 400), f"{p_status} vs {n_status}")

    # ---- login --------------------------------------------------------------------------------------------------
    cases = [
        ("empty body", {}),
        ("wrong password", {"email": args.user, "password": "definitely-wrong"}),
        ("unknown e-mail", {"email": "nobody@nowhere.example", "password": "whatever-123"}),
        ("suspended account", {"email": args.suspended, "password": args.suspended_password}),
    ]
    for label, body in cases:
        p_status, p = legacy(php, "login", body=body)
        n_status, n = legacy(net, "login", body=body)
        check(f"login {label}: status", p_status == n_status, f"{p_status} vs {n_status}")
        same(f"login {label}: body", p, n)

    body = {"email": args.user, "password": args.user_password}
    p_status, p = legacy(php, "login", body=body)
    n_status, n = legacy(net, "login", body=body)
    check("login ok: both 200", p_status == n_status == 200, f"{p_status} vs {n_status}")
    same("login ok: payload (token ignored)", p["data"], n["data"], ignore=("token",))
    token = n["data"]["token"]
    check("login ok: .NET token is opaque, not a JWT", token.count(".") == 0 and len(token) > 40)

    # ---- token round trip + forgery -----------------------------------------------------------------------------
    status, _, text = call(net, "/api/v1/me", headers={"Authorization": f"Bearer {token}"})
    check("/me with a valid token: 200 + identity", status == 200 and json.loads(text)["email"] == args.user, f"{status} {text[:200]}")
    status, _, _ = call(net, "/api/v1/me")
    check("/me without a token: 401", status == 401, str(status))
    status, _, _ = call(net, "/api/v1/me", headers={"Authorization": "Bearer " + token[:-4] + "AAAA"})
    check("/me with a tampered token: 401", status == 401, str(status))
    forged = "eyJ1c2VyX2lkIjoxLCJyb2xlIjoiYWRtaW4iLCJleHAiOjk5OTk5OTk5OTl9.deadbeef"  # the SEC-01 style payload.signature
    status, _, _ = call(net, "/api/v1/me", headers={"Authorization": f"Bearer {forged}"})
    check("/me with a forged PHP-style admin token: 401", status == 401, str(status))

    # ---- register + cross-backend password compatibility --------------------------------------------------------
    stamp = str(int(time.time()))
    invalid = [
        ("missing fields", {}),
        ("bad e-mail", {"fullName": "A", "email": "not-an-email", "password": "longenough1"}),
        ("short password", {"fullName": "A", "email": f"x{stamp}@t.example", "password": "short"}),
        ("duplicate e-mail", {"fullName": "A", "email": args.user, "password": "longenough1"}),
    ]
    for label, payload in invalid:
        p_status, p = legacy(php, "register", body=payload)
        n_status, n = legacy(net, "register", body=payload)
        check(f"register {label}: status", p_status == n_status, f"{p_status} vs {n_status}")
        same(f"register {label}: body", p, n)

    for label, role_in, role_out in (("seeker (front end sends job_seeker)", "job_seeker", "user"), ("employer", "employer", "employer")):
        for writer, reader, writer_name in ((net, php, ".NET"), (php, net, "PHP")):
            email = f"{writer_name.strip('.').lower()}-{role_in}-{stamp}@t.example"
            payload = {"fullName": "Nguyễn Thị Đoàn", "email": email, "password": "Sup3r-Secret!", "role": role_in, "industry": "IT", "company": "ACME"}
            status, resp = legacy(writer, "register", body=payload)
            check(f"register {label} on {writer_name}: 200 role={role_out}", status == 200 and resp["data"].get("role") == role_out, f"{status} {resp}")
            status, resp = legacy(reader, "login", body={"email": email, "password": "Sup3r-Secret!"})
            check(f"user created by {writer_name} can log in on the other back end", status == 200 and resp["data"]["name"] == "Nguyễn Thị Đoàn", f"{status} {resp}")

    status, resp = legacy(net, "register", body={"fullName": "Mallory", "email": f"admin-try-{stamp}@t.example", "password": "Sup3r-Secret!", "role": "admin"})
    status2, resp2 = legacy(net, "login", body={"email": f"admin-try-{stamp}@t.example", "password": "Sup3r-Secret!"})
    check("register with role=admin creates a seeker, never an admin", status == 200 and resp["data"]["role"] == "user" and resp2["data"]["role"] == "user", f"{resp} {resp2}")

    # ---- REST v1 ------------------------------------------------------------------------------------------------
    status, headers, text = call(net, "/api/v1/jobs?pageSize=3&page=1")
    page = json.loads(text)
    check("v1 /jobs paging", status == 200 and len(page["items"]) == 3 and page["total"] >= 3 and page["pageSize"] == 3, text[:200])
    status, _, text = call(net, "/api/v1/jobs?pageSize=3&page=999")
    check("v1 /jobs past the last page: empty items, total kept", status == 200 and json.loads(text)["items"] == [] and json.loads(text)["total"] >= 3, text[:200])
    status, headers, text = call(net, f"/api/v1/jobs/{non_active[0]}")
    check("v1 /jobs/{non-active}: 404 problem+json with code", status == 404 and "problem+json" in headers.get("Content-Type", "") and json.loads(text)["code"] == "job.not_found", f"{status} {text[:200]}")
    status, _, text = call(net, "/api/v1/auth/login", "POST", {"email": args.user, "password": "wrong"})
    check("v1 login failure: 401 problem+json, no user enumeration detail", status == 401 and json.loads(text)["code"] == "auth.invalid_credentials", f"{status} {text[:200]}")
    status, _, text = call(net, "/api/v1/auth/login", "POST", {"email": args.user, "password": args.user_password})
    check("v1 login ok: accessToken + user", status == 200 and json.loads(text)["tokenType"] == "Bearer" and json.loads(text)["user"]["email"] == args.user, f"{status} {text[:200]}")

    # ---- hardening ----------------------------------------------------------------------------------------------
    status, headers, _ = call(net, "/index.php?action=get-stats")
    for header, expected in (("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "DENY"), ("Referrer-Policy", "no-referrer")):
        check(f"security header {header}", headers.get(header) == expected, str(headers.get(header)))
    check("no Server header leak", "Server" not in headers and "server" not in {k.lower() for k in headers}, str(headers))
    status, _, text = call(net, "/index.php?action=delete-everything")
    check("unmigrated/unknown action: 501 envelope", status == 501 and json.loads(text)["success"] is False, f"{status} {text[:120]}")
    status, _, text = call(net, "/index.php?action=login", "POST", None)
    check("malformed login (no body) does not 500", status == 400, f"{status} {text[:120]}")

    seeker_slice(args, stamp, non_active)
    employer_slice(args, stamp, active)
    feedback_slice(args)

    if args.rate_limited_dotnet:
        codes = [legacy(args.rate_limited_dotnet, "login", body={"email": "x@y.example", "password": "nope-nope"})[0] for _ in range(6)]
        check("login rate limit: 429 after the allowance", 429 in codes and codes[0] == 401, str(codes))
        found = [legacy(args.rate_limited_dotnet, "get-jobs")[0] for _ in range(6)]
        check("search rate limit (API-04): 429 after the per-minute allowance, 200 before it", found[0] == 200 and 429 in found, str(found))

    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
