#!/usr/bin/env python3
"""BUG-25: an employer's create, edit, close and delete survive a page refresh. Real browser, real ASP.NET API, seeded MariaDB, no fetch mock.

Run it like moderation-e2e.py, whose server, API start-up and registration it uses (same variables, same scratch-database warning):

    JOBHOT_TEST_DB='Server=127.0.0.1;Database=jobhot;User ID=...;Password=...;CharSet=utf8mb4' python3 scripts/employer-jobs-e2e.py
"""
import datetime
import importlib.util
import os
import sys
import tempfile
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("moderation", ROOT / "scripts" / "moderation-e2e.py")
shared = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)


def run(base, email, shots):
    first = f"Kỹ sư bản đầu {shared.TOKEN}"
    second = f"Kỹ sư đã sửa {shared.TOKEN}"
    description = "Mô tả sau khi sửa tin."
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(**({"executable_path": os.environ["E2E_CHROMIUM"]} if os.environ.get("E2E_CHROMIUM") else {}))
        context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="vi-VN")
        context.add_init_script(shared.CONSENT)
        context.set_default_timeout(15_000)
        page = context.new_page()

        def jobs_tab():
            page.get_by_role("button", name="Quản lý tin đăng").first.click()

        def refresh():
            """A real reload: the list on screen afterwards can only come from the server."""
            page.reload()
            jobs_tab()

        def row(title):
            return page.get_by_role("row").filter(has_text=title)

        def saved(method, path, action):
            """Runs the action and waits for the API to accept the write, so the reload cannot overtake it."""
            with page.expect_response(lambda r: r.request.method == method and path in r.url) as answer:
                action()
            assert answer.value.ok, f"{method} {path}: {answer.value.status}"
            return answer.value

        try:
            page.goto(base + "/login")
            page.get_by_label("Email").fill(email)
            page.get_by_label("Mật khẩu", exact=False).first.fill(shared.PASSWORD)
            page.get_by_role("button", name="Đăng nhập", exact=True).click()
            page.wait_for_url(base + "/employer")

            # 1. create
            jobs_tab()
            page.get_by_role("button", name="Tạo tin mới").click()
            form = page.get_by_role("dialog")
            form.get_by_label("Tiêu đề công việc").fill(first)
            for label in ("Địa điểm", "Loại công việc", "Cấp bậc"):
                field = form.get_by_label(label)
                if not field.input_value():
                    field.select_option(index=1)
            form.get_by_label("Hạn nộp hồ sơ").fill((datetime.date.today() + datetime.timedelta(days=30)).isoformat())
            form.get_by_label("Mô tả công việc").fill("Mô tả ban đầu.")
            saved("POST", "/employer/jobs", lambda: form.get_by_role("button", name="Đăng tuyển dụng").click())
            refresh()
            expect(row(first)).to_contain_text("Chờ duyệt")
            shared.step("a new posting is still listed after a refresh")

            # 2. edit
            row(first).get_by_role("button", name="Sửa", exact=True).click()
            form = page.get_by_role("dialog")
            form.get_by_label("Tiêu đề công việc").fill(second)
            form.get_by_label("Mức lương").fill("20-25 triệu")
            form.get_by_label("Mô tả công việc").fill(description)
            saved("PUT", "/employer/jobs/", lambda: form.get_by_role("button", name="Lưu thay đổi").click())
            refresh()
            expect(row(second)).to_contain_text("20-25 triệu")
            expect(row(first)).to_have_count(0)
            row(second).get_by_role("button", name="Sửa", exact=True).click()
            expect(page.get_by_role("dialog").get_by_label("Mô tả công việc")).to_have_text(description)
            page.keyboard.press("Escape")
            expect(page.get_by_role("dialog")).to_have_count(0)
            shared.step("the edited title, salary and description survive a refresh")

            # 3. close
            saved("POST", "/close", lambda: row(second).get_by_role("button", name="Đóng tin", exact=True).click())
            refresh()
            expect(row(second)).to_contain_text("Đã đóng")
            expect(row(second).get_by_role("button", name="Mở lại", exact=True)).to_be_visible()
            shared.step("a closed posting stays closed after a refresh")

            # 4. delete
            row(second).get_by_role("button", name=f"Xóa tin {second}").click()
            confirm = page.get_by_role("dialog")
            deleted = saved("DELETE", "/employer/jobs/", lambda: confirm.get_by_role("button", name="Xóa", exact=True).click())
            refresh()
            # wait for the loaded, empty list: a count of 0 alone would also pass while the list is still loading
            expect(page.get_by_text("Chưa có tin tuyển dụng")).to_be_visible()
            expect(row(second)).to_have_count(0)
            job_id = deleted.url.rstrip("/").rsplit("/", 1)[1]
            status = page.evaluate("async (id) => (await fetch('/api/v1/jobs/' + id)).status", job_id)
            assert status == 404, f"the deleted posting answers {status}"
            shared.step("a deleted posting stays deleted after a refresh")
        except Exception:
            shots.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(shots / "employer.png"), full_page=True)
            print(f"--- at {page.url}; screenshot {shots / 'employer.png'}", file=sys.stderr)
            raise
        finally:
            browser.close()


def main():
    if not (shared.DIST / "index.html").is_file():
        sys.exit("dist/ is missing: npm run build")
    with tempfile.TemporaryDirectory() as scratch:
        process = None
        if os.environ.get("E2E_API"):
            api = os.environ["E2E_API"]
        else:
            api, _, _, process = shared.start_api(scratch)
        try:
            shared.Site.api = api
            server = ThreadingHTTPServer(("127.0.0.1", 0), partial(shared.Site, directory=str(shared.DIST)))
            threading.Thread(target=server.serve_forever, daemon=True).start()
            company = f"Công ty Sửa Tin {shared.TOKEN}"
            email = shared.register(api, "employer", "Nhà tuyển dụng kiểm thử", company=company)
            shared.complete_company(api, email, company)
            run(f"http://localhost:{server.server_address[1]}", email, ROOT / "test-results/employer-jobs")
            print("employer-jobs-e2e: OK")
        finally:
            if process:
                process.kill()


if __name__ == "__main__":
    main()
