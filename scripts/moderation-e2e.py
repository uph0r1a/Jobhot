#!/usr/bin/env python3
"""FEAT-01: the moderation workflow in a real browser against the real ASP.NET API and a seeded MariaDB, with no fetch mock.

An employer posts a job through the form, a guest cannot see it, an administrator approves it, the guest then can, a candidate applies, and the
applicant count rises for the employer and the administrator.

Run (after `bash scripts/reset-db.sh`, `dotnet build backend/JobHot.slnx -c Release` and `npm run build`):

    JOBHOT_TEST_DB='Server=127.0.0.1;Database=jobhot;User ID=...;Password=...;CharSet=utf8mb4' python3 scripts/moderation-e2e.py

The script starts the API itself (JOBHOT_API_DLL overrides the build it uses), creates its own administrator with `admin create`, registers its own
employer and candidate, and serves dist/ with /api proxied to the API, so browser and API share one origin as in production. To use an API that is
already running instead, set E2E_API (its base URL), E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD. It writes rows: use a scratch database only.
"""
import base64
import datetime
import http.client
import json
import os
import secrets
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
CONSENT = "localStorage.setItem('jobhot.consent', JSON.stringify({v: 1, diagnostics: false, at: '2026-01-01T00:00:00.000Z'}));"
PASSWORD = "Moderation#" + secrets.token_hex(6)  # pragma: allowlist secret (made up per run)
TOKEN = secrets.token_hex(4)


class Site(SimpleHTTPRequestHandler):
    """dist/ with the single-page fallback, and /api and /health passed to the API with Host and Origin untouched."""

    api = ""

    def log_message(self, *args):
        pass

    def handle(self):
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError):
            pass  # the browser left a page while an answer was on its way

    def _proxy(self):
        target = urlsplit(self.api)
        connection = http.client.HTTPConnection(target.hostname, target.port, timeout=30)
        length = int(self.headers.get("Content-Length") or 0)
        headers = {k: v for k, v in self.headers.items() if k.lower() not in ("connection", "content-length")}
        connection.request(self.command, self.path, body=self.rfile.read(length) if length else None, headers=headers)
        answer = connection.getresponse()
        body = answer.read()
        self.send_response(answer.status)
        for name, value in answer.getheaders():  # keeps every Set-Cookie
            if name.lower() not in ("connection", "transfer-encoding", "content-length", "server", "date"):
                self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith(("/api/", "/health")):
            return self._proxy()
        if not (DIST / urlsplit(self.path).path.lstrip("/")).is_file():
            self.path = "/app-shell.html"
        return super().do_GET()

    do_POST = do_PUT = do_PATCH = do_DELETE = _proxy


def start_api(scratch):
    """Creates an administrator and starts the built API. Returns (base URL, admin e-mail, admin password, process)."""
    database = os.environ.get("JOBHOT_TEST_DB")
    if not database:
        sys.exit("set JOBHOT_TEST_DB to a scratch MariaDB (or E2E_API with E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD)")
    dll = Path(os.environ.get("JOBHOT_API_DLL", ROOT / "backend/src/JobHot.Api/bin/Release/net10.0/JobHot.Api.dll"))
    if not dll.is_file():
        sys.exit(f"{dll} is missing: dotnet build backend/JobHot.slnx -c Release")
    url = "http://127.0.0.1:8097"
    env = {
        **os.environ,
        "ASPNETCORE_ENVIRONMENT": "Development",
        "ASPNETCORE_URLS": url,
        "ConnectionStrings__JobHot": database,
        "Security__HashKey": base64.b64encode(secrets.token_bytes(32)).decode(),
        "Storage__Path": str(Path(scratch) / "files"),
        "RateLimiting__AuthPermitsPerMinute": "1000",
        "RateLimiting__SearchPermitsPerMinute": "1000",
    }
    email = f"admin-{TOKEN}@example.com"
    created = subprocess.run(["dotnet", str(dll), "admin", "create", "--email", email, "--name", "Quản trị kiểm thử"], env=env, cwd=dll.parent, capture_output=True, text=True, timeout=120)
    marker = "Password (shown once, stored nowhere else): "
    lines = [line.strip() for line in created.stdout.splitlines() if line.strip().startswith(marker)]
    if created.returncode or not lines:
        sys.exit("admin create failed:\n" + created.stdout + created.stderr)
    log = open(Path(scratch) / "api.log", "w", encoding="utf-8")
    process = subprocess.Popen(["dotnet", str(dll)], env=env, cwd=dll.parent, stdout=log, stderr=subprocess.STDOUT)
    for _ in range(90):
        try:
            urllib.request.urlopen(url + "/api/v1/stats", timeout=2)
            return url, email, lines[0][len(marker):], process
        except OSError:
            if process.poll() is not None:
                break
            time.sleep(1)
    process.kill()
    sys.exit("the API did not start:\n" + (Path(scratch) / "api.log").read_text(encoding="utf-8")[-4000:])


def register(api, role, name, tag="", **extra):
    email = f"{role}{tag}-{TOKEN}@example.com"
    body = {"fullName": name, "email": email, "password": PASSWORD, "role": role, "acceptTerms": True, "industry": "Công nghệ thông tin", **extra}
    request = urllib.request.Request(api + "/api/v1/auth/register", json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=30) as answer:
        assert answer.status == 201, f"register {role}: {answer.status}"
    return email


def call(api, method, path, body=None, token=None):
    """One JSON request straight to the API, for setting a test up. A refusal raises."""
    headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    request = urllib.request.Request(api + "/api/v1" + path, None if body is None else json.dumps(body).encode(), headers, method=method)
    with urllib.request.urlopen(request, timeout=30) as answer:
        return json.loads(answer.read() or "{}")


def complete_company(api, email, company):
    """A posting needs the company's name, address and description; registration only takes the name. Returns a token for the employer."""
    token = call(api, "POST", "/auth/login", {"email": email, "password": PASSWORD})["accessToken"]
    call(api, "PUT", "/employer/company", {"company": company, "email": email, "address": "1 Tràng Tiền, Hà Nội", "bio": "Công ty dùng cho kiểm thử."}, token)
    return token


def step(text):
    print("ok  ", text, flush=True)


def run(base, admin_email, admin_password, employer_email, seeker_email, seeker_name, shots):
    title = f"Kỹ sư kiểm duyệt {TOKEN}"
    search = f"{base}/jobs?keyword={quote(title)}"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        pages = {}

        def visitor(who, email=None, password=PASSWORD, home=None):
            context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="vi-VN")
            context.add_init_script(CONSENT)
            context.set_default_timeout(15_000)
            page = pages[who] = context.new_page()
            if email:
                page.goto(base + "/login")
                page.get_by_label("Email").fill(email)
                page.get_by_label("Mật khẩu", exact=False).first.fill(password)
                page.get_by_role("button", name="Đăng nhập", exact=True).click()
                page.wait_for_url(base + home)
            return page

        def employer_row(page):
            page.goto(base + "/employer")
            page.get_by_role("button", name="Quản lý tin đăng").first.click()
            return page.get_by_role("row").filter(has_text=title)

        def admin_row(page):
            page.goto(base + "/admin")
            page.get_by_role("button", name="Quản lý bài đăng").first.click()
            page.get_by_label("Tìm tiêu đề hoặc công ty").fill(TOKEN)
            return page.get_by_role("row").filter(has_text=title)

        try:
            # 1. the employer posts through the form
            employer = visitor("employer", employer_email, home="/employer")
            employer.get_by_role("button", name="Quản lý tin đăng").first.click()
            employer.get_by_role("button", name="Tạo tin mới").click()
            form = employer.get_by_role("dialog")
            form.get_by_label("Tiêu đề công việc").fill(title)
            for label in ("Địa điểm", "Loại công việc", "Cấp bậc"):
                field = form.get_by_label(label)
                if not field.input_value():
                    field.select_option(index=1)
            form.get_by_label("Hạn nộp hồ sơ").fill((datetime.date.today() + datetime.timedelta(days=30)).isoformat())
            form.get_by_label("Mô tả công việc").fill("Tin được tạo bởi kiểm thử quy trình duyệt.")
            form.get_by_role("button", name="Đăng tuyển dụng").click()
            row = employer_row(employer)
            expect(row).to_contain_text("Chờ duyệt")
            expect(row).to_contain_text("0 ứng viên")
            listed = employer.request.get(base + "/api/v1/employer/jobs?pageSize=50").json()["items"]
            job_id = next(job["id"] for job in listed if job["title"] == title)
            step(f"a new posting (id {job_id}) is pending with no applicants")

            # 2. a guest cannot see it
            guest = visitor("guest")
            assert guest.request.get(f"{base}/api/v1/jobs/{job_id}").status == 404, "a pending job is served to a guest"
            guest.goto(search)
            expect(guest.get_by_text("Không tìm thấy việc phù hợp")).to_be_visible()
            expect(guest.get_by_role("link", name=title)).to_have_count(0)
            step("a guest cannot find or open the pending posting")

            # 3. the administrator approves it
            admin = visitor("admin", admin_email, admin_password, "/admin")
            row = admin_row(admin)
            expect(row).to_contain_text("Chờ duyệt")
            row.get_by_role("button", name="Duyệt", exact=True).click()
            expect(row).to_contain_text("Đang tuyển")
            step("the administrator approves it")

            # 4. now it is public
            guest.goto(search)
            guest.get_by_role("link", name=title).first.click()
            expect(guest.get_by_role("heading", name=title).first).to_be_visible()
            assert guest.request.get(f"{base}/api/v1/jobs/{job_id}").status == 200
            step("the guest finds and opens the approved posting")

            # 5. a candidate applies, and both counts follow
            seeker = visitor("seeker", seeker_email, home="/jobs")
            seeker.goto(f"{base}/jobs/{job_id}")
            seeker.get_by_role("button", name="Ứng tuyển ngay").first.click()
            expect(seeker.get_by_role("button", name="Đã ứng tuyển").first).to_be_visible()
            expect(employer_row(employer)).to_contain_text("1 ứng viên")
            employer.get_by_role("button", name="Quản lý ứng viên").first.click()
            expect(employer.get_by_text(seeker_name).first).to_be_visible()
            expect(admin_row(admin).get_by_role("cell", name="1", exact=True)).to_be_visible()
            step("after an application the employer and the administrator both show 1 applicant")
        except Exception:
            shots.mkdir(parents=True, exist_ok=True)
            for who, page in pages.items():
                page.screenshot(path=str(shots / f"{who}.png"), full_page=True)
                print(f"--- {who} was at {page.url}; screenshot {shots / f'{who}.png'}", file=sys.stderr)
            raise
        finally:
            browser.close()


def main():
    if not (DIST / "index.html").is_file():
        sys.exit("dist/ is missing: npm run build")
    with tempfile.TemporaryDirectory() as scratch:
        process = None
        if os.environ.get("E2E_API"):
            api, admin_email, admin_password = os.environ["E2E_API"], os.environ["E2E_ADMIN_EMAIL"], os.environ["E2E_ADMIN_PASSWORD"]
        else:
            api, admin_email, admin_password, process = start_api(scratch)
        try:
            Site.api = api
            server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Site, directory=str(DIST)))
            threading.Thread(target=server.serve_forever, daemon=True).start()
            base = f"http://localhost:{server.server_address[1]}"  # plain http: the API then uses its non-Secure session cookie
            seeker_name = f"Ứng viên {TOKEN}"
            employer = register(api, "employer", "Nhà tuyển dụng kiểm thử", company=f"Công ty Kiểm Duyệt {TOKEN}")
            complete_company(api, employer, f"Công ty Kiểm Duyệt {TOKEN}")
            seeker = register(api, "user", seeker_name)
            run(base, admin_email, admin_password, employer, seeker, seeker_name, ROOT / "test-results/moderation")
            print("moderation-e2e: OK")
        finally:
            if process:
                process.kill()


if __name__ == "__main__":
    main()
