#!/usr/bin/env python3
"""PRAC-17: the four main journeys (login, search, apply, employer post then admin approve) in real Chromium against the built app.

The API is a small in-memory fake, so this needs no .NET or database and can run on every change. It proves the screens work together, not the
server: scripts/moderation-e2e.py runs post, approve and apply against the real API. Needs `npm run build` and `pip install playwright` with a
Chromium. Without them it says so and exits 0; REQUIRE_BROWSER=1 (CI) makes that a failure.
"""
import json
import os
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).parent))
import rest_stub  # noqa: E402

DIST = Path(__file__).resolve().parent.parent / "dist"
PASSWORD = "Mat-khau-thu-nghiem-1"
USERS = {f"{role}@example.com": {"id": n, "name": name, "email": f"{role}@example.com", "role": role, "industry": None, "company": company, "avatar": None}
         for n, (role, name, company) in enumerate((("user", "Ứng Viên", None), ("employer", "Nhà Tuyển", "Công ty Thử"), ("admin", "Quản Trị", None)), 1)}


class App(SimpleHTTPRequestHandler):
    """dist/ with the single-page fallback."""

    def log_message(self, *args):
        pass

    def send_head(self):
        if not Path(self.translate_path(self.path)).exists():
            self.path = "/app-shell.html" if (DIST / "app-shell.html").exists() else "/index.html"
        return super().send_head()


def dto(job):
    """rest_stub takes the snake_case names of the older check scripts for these two."""
    return rest_stub.job_dto({**job, "work_type": job.get("workType"), "created_at": job.get("createdAt")})


class Api:
    """One visitor's view of the shared jobs."""

    def __init__(self, jobs, applied, unknown):
        self.jobs, self.applied, self.unknown, self.user = jobs, applied, unknown, None

    def page(self, items):
        return {"items": items, "page": 1, "pageSize": 20, "total": len(items)}

    def row(self, job):
        return {**{k: job.get(k) for k in ("id", "title", "company", "location", "workType", "level", "salary", "status", "deadline")},
                "createdAt": "2026-12-01T00:00:00", "categoryId": None, "categoryName": None, "categoryIcon": None, "rejectReason": None,
                "screeningFlags": None, "requiresCv": False, "version": "1", "applicationCount": len(self.applied.get(job["id"], []))}

    def answer(self, method, path, query, body):
        parts = path.strip("/").split("/")
        public = [j for j in self.jobs if j["status"] == "active"]
        if path == "/auth/login":
            user = USERS.get(body["email"])
            if not user or body["password"] != PASSWORD:
                return 401, {"code": "auth.invalid_credentials", "detail": "Email hoặc mật khẩu không đúng.", "status": 401}
            self.user = user
            return 200, {"accessToken": None, "tokenType": "Bearer", "expiresIn": 3600, "user": user}
        if path == "/auth/refresh":
            return 204, None
        if path == "/me":
            return (200, self.user) if self.user else (401, {"status": 401})
        if path == "/me/consent":
            return 200, {"required": False, "version": "2026-12-28"}
        if path == "/email-verification":
            return 200, {"required": False}
        if path == "/me/profile":
            return 200, {**dict.fromkeys(["phone", "dob", "gender", "address", "position", "experience", "skills", "industry", "bio", "education", "avatar"]),
                         "id": 1, "fullName": "Ứng Viên", "email": "user@example.com", "cvName": "cv.pdf"}
        if path == "/jobs/search":
            word = (query.get("q") or query.get("search") or query.get("keyword") or [""])[0].lower()
            found = [j for j in public if word in j["title"].lower()]
            empty = {k: [] for k in ("type", "level", "category", "mode", "experience", "company")}
            return 200, {"items": [dto(j) for j in found], "page": 1, "pageSize": 10, "total": len(found), "facets": empty, "words": [], "featuredIds": []}
        if parts[0] == "jobs" and len(parts) == 3 and parts[2] == "applications":
            self.applied.setdefault(int(parts[1]), []).append(self.user["id"])
            return 201, None
        if parts[0] == "jobs" and len(parts) == 2 and parts[1].isdigit():
            job = next((j for j in public if j["id"] == int(parts[1])), None)
            return (200, {"job": dto(job), "relatedJobs": []}) if job else (404, {"status": 404})
        if path == "/employer/jobs" and method == "POST":
            job = {**body, "id": len(self.jobs) + 1, "company": "Công ty Thử", "status": "pending", "createdAt": "2026-12-01T00:00:00"}
            self.jobs.append(job)
            return 201, {"id": job["id"]}
        if path == "/employer/jobs":
            return 200, self.page([self.row(j) for j in self.jobs])
        if path == "/employer/summary":
            return 200, dict.fromkeys(["activeJobs", "pendingJobs", "closedJobs", "totalApplicants", "newApplicants", "shortlistedApplicants"], 0)
        if path == "/employer/company":
            return 200, {"company": "Công ty Thử", "industry": "Công nghệ", "email": "employer@example.com", "website": None, "bio": "Mô tả",
                         "address": "Hà Nội", "size": None, "taxCode": None, "verified": False, "logo": None}
        if path == "/admin/jobs":
            wanted = query.get("status", [None])[0]
            return 200, self.page([self.row(j) for j in self.jobs if wanted in (None, j["status"])])
        if parts[:2] == ["admin", "jobs"] and parts[-1] == "approve":
            next(j for j in self.jobs if j["id"] == int(parts[2]))["status"] = "active"
            return 204, None
        if path == "/me/notifications":
            return 200, {**self.page([]), "unread": 0}
        if path == "/employer/applications":
            return 200, self.page([])
        if path == "/admin/stats":
            return 200, {**dict.fromkeys(["totalJobs", "openJobs", "activeJobs", "pendingJobs", "totalUsers", "totalEmployers", "totalSeekers", "totalCategories", "totalApplications"], 0), "categoryStats": []}
        if parts[:2] == ["me", "jobs"] and parts[-1] == "state":
            return 200, {"saved": False, "applied": int(parts[2]) in self.applied, "rating": None}
        if path in ("/admin/analytics", "/admin/insights"):
            return 200, {"applicationsPerDay": [], "topCategories": [], "topCompanies": []}
        if path == "/me/account/2fa":
            return 200, {"enabled": True, "required": False, "recoveryCodesLeft": 8}
        if path == "/categories":
            return 200, self.page([{"id": 1, "name": "Công nghệ thông tin", "icon": None, "jobCount": len(public)}])
        self.unknown.add(f"{method} {path}")
        return 404, {"status": 404, "detail": "not stubbed"}


def run(playwright, base):
    from playwright.sync_api import expect

    jobs = [{"id": n, "title": title, "company": "Công ty Thử", "location": "Hà Nội", "workType": "Toàn thời gian", "level": "Junior", "status": "active",
             "deadline": "2099-12-31", "createdAt": "2026-12-01T00:00:00"} for n, title in ((1, "Lập trình viên Frontend"), (2, "Kế toán tổng hợp"))]
    applied, unknown = {}, set()
    browser = playwright.chromium.launch()

    def visitor(email=None):
        context = browser.new_context(service_workers="block", viewport={"width": 1280, "height": 900})
        context.add_init_script("localStorage.setItem('jobhot.consent', 'essential')")
        api = Api(jobs, applied, unknown)

        def handle(route):
            url = urlsplit(route.request.url)
            raw = route.request.post_data
            status, body = api.answer(route.request.method, url.path.removeprefix("/api/v1"), parse_qs(url.query), json.loads(raw) if raw else None)
            route.fulfill(status=status, content_type="application/json", body="" if body is None else json.dumps(body))

        context.route("**/api/v1/**", handle)
        page = context.new_page()
        page.set_default_timeout(15_000)
        if email:
            login(page, email, PASSWORD)
            expect(page).not_to_have_url(f"{base}/login")
        return page

    def login(page, email, password):
        page.goto(f"{base}/login")
        page.get_by_label("Email").fill(email)
        page.get_by_label("Mật khẩu", exact=False).first.fill(password)
        page.get_by_role("button", name="Đăng nhập", exact=True).click()

    def login_flow():
        page = visitor()
        login(page, "user@example.com", "sai-mat-khau-123")
        expect(page.get_by_text("Email hoặc mật khẩu không đúng", exact=False).first).to_be_visible()
        page.get_by_label("Mật khẩu", exact=False).first.fill(PASSWORD)
        page.get_by_role("button", name="Đăng nhập", exact=True).click()
        expect(page).not_to_have_url(f"{base}/login")

    def search_flow():
        page = visitor()
        page.goto(f"{base}/jobs")
        expect(page.get_by_role("link", name="Kế toán tổng hợp").first).to_be_visible()
        page.wait_for_load_state("networkidle")  # the plain keyword box is swapped for the suggesting one once loaded
        page.get_by_label("Từ khoá").first.fill("Frontend")
        page.get_by_role("button", name="Tìm việc").first.click()
        expect(page.get_by_role("link", name="Lập trình viên Frontend").first).to_be_visible()
        expect(page.get_by_role("link", name="Kế toán tổng hợp")).to_have_count(0)

    def apply_flow():
        page = visitor("user@example.com")
        page.goto(f"{base}/jobs/1")
        page.get_by_role("button", name="Ứng tuyển ngay").first.click()
        page.get_by_role("button", name="Gửi đơn ứng tuyển").click()
        expect(page.get_by_role("button", name="Đã ứng tuyển").first).to_be_visible()
        assert applied == {1: [1]}, applied

    def post_and_approve_flow():
        title = "Kỹ sư kiểm thử tự động"
        employer = visitor("employer@example.com")
        employer.goto(f"{base}/employer")
        employer.get_by_role("button", name="Quản lý tin đăng").first.click()
        employer.get_by_role("button", name="Tạo tin mới").click()
        form = employer.get_by_role("dialog")
        form.get_by_label("Tiêu đề công việc").fill(title)
        for label in ("Địa điểm", "Loại công việc", "Cấp bậc"):
            field = form.get_by_label(label)
            if field.evaluate("node => node.tagName") == "SELECT":
                field.select_option(index=1)
            else:
                field.fill("Hà Nội")
        form.get_by_label("Hạn nộp hồ sơ").fill("2099-01-31")
        form.get_by_label("Mô tả công việc").fill("Tin tạo bởi kiểm thử.")
        form.get_by_role("button", name="Đăng tuyển dụng").click()
        expect(employer.get_by_role("row").filter(has_text=title)).to_contain_text("Chờ duyệt")

        guest = visitor()
        guest.goto(f"{base}/jobs?keyword=tự động")
        expect(guest.get_by_role("link", name=title)).to_have_count(0)

        admin = visitor("admin@example.com")
        admin.goto(f"{base}/admin")
        admin.get_by_role("button", name="Quản lý bài đăng").first.click()
        row = admin.get_by_role("row").filter(has_text=title)
        row.get_by_role("button", name="Duyệt", exact=True).click()
        expect(row).to_contain_text("Đang tuyển")

        guest.reload()
        expect(guest.get_by_role("link", name=title).first).to_be_visible()

    failed = 0
    for flow in (login_flow, search_flow, apply_flow, post_and_approve_flow):
        try:
            flow()
            print(f"ok   {flow.__name__}")
        except Exception as error:  # noqa: BLE001 - report every journey, not only the first failure
            failed += 1
            print(f"FAIL {flow.__name__}: {str(error)[:600]}")
        finally:
            for context in browser.contexts:
                context.close()
    if unknown and failed:
        print("requests the fake did not know:", sorted(unknown))
    browser.close()
    return failed


def main():
    try:
        from playwright.sync_api import sync_playwright
        if not (DIST / "index.html").exists():
            raise RuntimeError("dist/ is missing: run npm run build")
        with sync_playwright() as probe:
            probe.chromium.launch().close()
    except Exception as error:  # noqa: BLE001
        print(f"flows-e2e skipped: {str(error)[:200]}")
        return 1 if os.environ.get("REQUIRE_BROWSER") else 0
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(App, directory=str(DIST)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as playwright:
        failed = run(playwright, f"http://127.0.0.1:{server.server_port}")
    server.shutdown()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
