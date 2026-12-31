#!/usr/bin/env python3
"""BUG-26: two employers each see only their own postings. Real browser, real ASP.NET API, seeded MariaDB, no fetch mock.

Both sign in one after the other in the same browser, so a list left over from the first session would be caught too. Each employer's token is
also tried against the other's posting. Run it like moderation-e2e.py, whose server, API start-up and registration it uses:

    JOBHOT_TEST_DB='Server=127.0.0.1;Database=jobhot;User ID=...;Password=...;CharSet=utf8mb4' python3 scripts/employer-lists-e2e.py
"""
import datetime
import importlib.util
import os
import sys
import tempfile
import threading
import urllib.error
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("moderation", ROOT / "scripts" / "moderation-e2e.py")
shared = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)


def employer(api, letter):
    """A registered employer with one posting, set up over HTTP."""
    company = f"Công ty Danh Sách {letter} {shared.TOKEN}"
    email = shared.register(api, "employer", f"Nhà tuyển dụng {letter}", tag=f"-{letter.lower()}", company=company)
    token = shared.complete_company(api, email, company)
    title = f"Vị trí riêng của bên {letter} {shared.TOKEN}"
    posting = {"title": title, "description": "Tin dùng cho kiểm thử danh sách.", "location": "Hà Nội", "workType": "Full-time", "level": "Nhân viên",
               "quantity": 1, "deadline": (datetime.date.today() + datetime.timedelta(days=30)).isoformat()}
    job_id = shared.call(api, "POST", "/employer/jobs", posting, token)["id"]
    return {"letter": letter, "email": email, "token": token, "title": title, "id": job_id}


def status_of(api, method, path, token):
    try:
        shared.call(api, method, path, None, token)
        return 200
    except urllib.error.HTTPError as refused:
        return refused.code


def refuse_strangers(api, one, two):
    for viewer, owner in ((one, two), (two, one)):
        for method, suffix in (("GET", ""), ("POST", "/close"), ("DELETE", "")):
            status = status_of(api, method, f"/employer/jobs/{owner['id']}{suffix}", viewer["token"])
            assert status == 404, f"{viewer['letter']} got {status} from {method} {suffix or 'the posting'} of {owner['letter']}"
        # and the owner still has it, untouched
        assert shared.call(api, "GET", f"/employer/jobs/{owner['id']}", None, owner["token"])["status"] == "pending"
    shared.step("neither employer can read, close or delete the other's posting by its id")


def run(base, one, two, shots):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(**({"executable_path": os.environ["E2E_CHROMIUM"]} if os.environ.get("E2E_CHROMIUM") else {}))
        context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="vi-VN")
        context.add_init_script(shared.CONSENT)
        context.set_default_timeout(15_000)
        page = context.new_page()

        def only_own(own, other):
            page.get_by_role("button", name="Quản lý tin đăng").first.click()
            # the employer's own row first: it proves the list has loaded before anything is said to be missing
            expect(page.get_by_role("row").filter(has_text=own["title"])).to_have_count(1)
            expect(page.get_by_role("row").filter(has_text=other["title"])).to_have_count(0)
            expect(page.get_by_text("1 tin tuyển dụng", exact=True)).to_be_visible()

        try:
            for own, other in ((one, two), (two, one), (one, two)):
                page.goto(base + "/login")
                page.get_by_label("Email").fill(own["email"])
                page.get_by_label("Mật khẩu", exact=False).first.fill(shared.PASSWORD)
                page.get_by_role("button", name="Đăng nhập", exact=True).click()
                page.wait_for_url(base + "/employer")
                only_own(own, other)
                page.reload()
                only_own(own, other)
                shared.step(f"employer {own['letter']} sees only their own posting, before and after a refresh")
                page.get_by_role("button", name="Đăng xuất").first.click()
                expect(page.get_by_role("button", name="Đăng xuất")).to_have_count(0)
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
            one, two = employer(api, "A"), employer(api, "B")
            refuse_strangers(api, one, two)
            run(f"http://localhost:{server.server_address[1]}", one, two, ROOT / "test-results/employer-lists")
            print("employer-lists-e2e: OK")
        finally:
            if process:
                process.kill()


if __name__ == "__main__":
    main()
