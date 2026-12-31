#!/usr/bin/env python3
"""BUG-35: a message sent from the contact form reaches the administrator's inbox, and no IP address is shown. Real browser, real ASP.NET API,
seeded MariaDB, no fetch mock.

Run it like moderation-e2e.py, whose server, API start-up and helpers it uses (E2E_API also needs E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD):

    JOBHOT_TEST_DB='Server=127.0.0.1;Database=jobhot;User ID=...;Password=...;CharSet=utf8mb4' python3 scripts/feedback-e2e.py
"""
import importlib.util
import os
import re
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

NAME = f"Người gửi {shared.TOKEN}"
EMAIL = f"feedback-{shared.TOKEN}@example.com"
MESSAGE = f"Phản hồi kiểm thử {shared.TOKEN}: trang tìm việc rất dễ dùng."
# the browser and the site's proxy are on this machine, so this is the address the API stores for the sender
ADDRESS = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b|::1\b|::ffff:", re.IGNORECASE)
FIELDS = {"id", "name", "email", "message", "createdAt", "status", "resolvedAt"}


def run(api, base, admin_email, admin_password, shots):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(**({"executable_path": os.environ["E2E_CHROMIUM"]} if os.environ.get("E2E_CHROMIUM") else {}))

        def visitor():
            context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="vi-VN")
            context.add_init_script(shared.CONSENT)
            context.set_default_timeout(15_000)
            return context.new_page()

        guest, admin = visitor(), visitor()
        try:
            guest.goto(base + "/contact")
            form = guest.get_by_role("region", name="Gửi phản hồi")
            form.get_by_label("Họ và tên").fill(NAME)
            form.get_by_label("Email").fill(EMAIL)
            form.get_by_label("Nội dung").fill(MESSAGE)
            form.get_by_role("button", name="Gửi phản hồi", exact=True).click()
            expect(form).to_contain_text("Đã gửi thành công")
            shared.step("a guest sends a message from the contact form")

            admin.goto(base + "/login")
            admin.get_by_label("Email").fill(admin_email)
            admin.get_by_label("Mật khẩu", exact=False).first.fill(admin_password)
            admin.get_by_role("button", name="Đăng nhập", exact=True).click()
            admin.wait_for_url(base + "/admin")
            admin.goto(base + "/admin?tab=messages")
            admin.get_by_label("Tìm trong tin nhắn").fill(shared.TOKEN)
            card = admin.get_by_role("listitem").filter(has_text=MESSAGE)
            expect(card).to_have_count(1)
            expect(card).to_contain_text(NAME)
            expect(card).to_contain_text(EMAIL)
            shared.step("the message is in the administrator's inbox, with its sender")

            shown = card.inner_html()
            assert not ADDRESS.search(shown), f"an IP address is in the message's markup: {ADDRESS.search(shown)[0]}"
            token = shared.call(api, "POST", "/auth/login", {"email": admin_email, "password": admin_password})["accessToken"]
            (item,) = [m for m in shared.call(api, "GET", f"/admin/messages?search={shared.TOKEN}", None, token)["items"] if m["email"] == EMAIL]
            assert set(item) <= FIELDS, f"the API sends more than the inbox needs: {set(item) - FIELDS}"
            assert not any(ADDRESS.search(str(value)) for value in item.values()), f"an IP address is in the API's answer: {item}"
            shared.step("neither the inbox nor the API's answer gives the sender's IP address")
        except Exception:
            shots.mkdir(parents=True, exist_ok=True)
            for who, page in (("guest", guest), ("admin", admin)):
                page.screenshot(path=str(shots / f"{who}.png"), full_page=True)
                print(f"--- {who} at {page.url}; screenshot {shots / (who + '.png')}", file=sys.stderr)
            raise
        finally:
            browser.close()


def main():
    if not (shared.DIST / "index.html").is_file():
        sys.exit("dist/ is missing: npm run build")
    with tempfile.TemporaryDirectory() as scratch:
        process = None
        if os.environ.get("E2E_API"):
            api, admin_email, admin_password = os.environ["E2E_API"], os.environ["E2E_ADMIN_EMAIL"], os.environ["E2E_ADMIN_PASSWORD"]
        else:
            api, admin_email, admin_password, process = shared.start_api(scratch)
        try:
            shared.Site.api = api
            server = ThreadingHTTPServer(("127.0.0.1", 0), partial(shared.Site, directory=str(shared.DIST)))
            threading.Thread(target=server.serve_forever, daemon=True).start()
            run(api, f"http://localhost:{server.server_address[1]}", admin_email, admin_password, ROOT / "test-results/feedback")
            print("feedback-e2e: OK")
        finally:
            if process:
                process.kill()


if __name__ == "__main__":
    main()
