#!/usr/bin/env python3
"""BUG-27 and NEW-51: an employer opens a job's applicants, changes a status and downloads the CV. Real browser, real ASP.NET API, seeded
MariaDB, no fetch mock.

The status must survive a reload (and be what the candidate is told), and the downloaded file must be byte for byte the uploaded one. The CV
dialog holds no demo text and no fake link, and a CV uploaded under a hostile name downloads under a safe one. Run it like
moderation-e2e.py, whose server, API start-up and registration it uses (E2E_API also needs E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD):

    JOBHOT_TEST_DB='Server=127.0.0.1;Database=jobhot;User ID=...;Password=...;CharSet=utf8mb4' python3 scripts/applicants-e2e.py
"""
import datetime
import importlib.util
import os
import re
import sys
import tempfile
import threading
import urllib.request
from urllib.parse import unquote
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("moderation", ROOT / "scripts" / "moderation-e2e.py")
shared = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)

# unique per run, so a file left by another run cannot pass the comparison
CV = b"%PDF-1.4\n% JobHot BUG-27 " + shared.TOKEN.encode() + b"\n" + bytes(range(256)) + b"\n%%EOF\n"


# what a candidate's file may be called: folders, characters Windows refuses and markup (no quote, which would end the upload's own header)
HOSTILE_NAME = f"../../.Hồ sơ:*?<{shared.TOKEN}>|.pdf"
UNSAFE = re.compile(r'[\x00-\x1f\x7f/\\":*?<>|]')
DEMO = re.compile(r"\bdemo\b|lorem ipsum|placeholder|CV mẫu|dữ liệu mẫu", re.IGNORECASE)


def safe_name(name):
    return bool(name) and not UNSAFE.search(name) and not name.startswith(".") and name.lower().endswith(".pdf") and len(name) <= 120


def sent_name(disposition):
    """The file name the API put in Content-Disposition, preferring the UTF-8 form, as the browser does."""
    encoded = re.search(r"filename\*=UTF-8''([^;]+)", disposition, re.IGNORECASE)
    plain = re.search(r'filename="?([^";]+)"?', disposition, re.IGNORECASE)
    return unquote(encoded[1]) if encoded else plain[1] if plain else ""


def check_dialog(dialog, email):
    """NEW-51: every link in the CV dialog goes somewhere real, and none of its text is demo filler."""
    for link in dialog.locator("a").all():
        href = link.get_attribute("href") or ""
        assert href == f"mailto:{email}" or href.startswith(("tel:", "blob:", "/")), f"a link that leads nowhere in the CV dialog: {href!r}"
    found = DEMO.search(dialog.inner_text())
    assert not found, f"demo text in the CV dialog: {found[0]}"


def upload_cv(api, token):
    boundary = "jobhot-" + shared.TOKEN
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{HOSTILE_NAME}"\r\nContent-Type: application/pdf\r\n\r\n').encode() + CV + f"\r\n--{boundary}--\r\n".encode()
    request = urllib.request.Request(api + "/api/v1/me/cv", body, {"Content-Type": f"multipart/form-data; boundary={boundary}", "Authorization": f"Bearer {token}"}, method="PUT")
    with urllib.request.urlopen(request, timeout=30) as answer:
        assert answer.status == 200, f"CV upload: {answer.status}"


def prepare(api, admin_email, admin_password):
    """An approved posting with one candidate who applied with a CV, set up over HTTP."""
    company = f"Công ty Tuyển Chọn {shared.TOKEN}"
    employer = shared.register(api, "employer", "Nhà tuyển dụng kiểm thử", company=company)
    employer_token = shared.complete_company(api, employer, company)
    title = f"Vị trí có ứng viên {shared.TOKEN}"
    posting = {"title": title, "description": "Tin dùng cho kiểm thử ứng viên.", "location": "Hà Nội", "workType": "Full-time", "level": "Nhân viên",
               "quantity": 1, "deadline": (datetime.date.today() + datetime.timedelta(days=30)).isoformat()}
    job_id = shared.call(api, "POST", "/employer/jobs", posting, employer_token)["id"]
    admin_token = shared.call(api, "POST", "/auth/login", {"email": admin_email, "password": admin_password})["accessToken"]
    shared.call(api, "POST", f"/admin/jobs/{job_id}/approve", None, admin_token)

    name = f"Ứng viên {shared.TOKEN}"
    seeker = shared.register(api, "user", name)
    seeker_token = shared.call(api, "POST", "/auth/login", {"email": seeker, "password": shared.PASSWORD})["accessToken"]
    upload_cv(api, seeker_token)
    shared.call(api, "POST", f"/jobs/{job_id}/applications", {}, seeker_token)
    return {"employer": employer, "seeker": seeker, "seeker_token": seeker_token, "name": name, "job_id": job_id, "title": title}


def run(api, base, data, shots):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(**({"executable_path": os.environ["E2E_CHROMIUM"]} if os.environ.get("E2E_CHROMIUM") else {}))
        context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="vi-VN", accept_downloads=True)
        context.add_init_script(shared.CONSENT)
        context.set_default_timeout(15_000)
        page = context.new_page()

        def applicant():
            page.get_by_role("button", name="Quản lý ứng viên").first.click()
            return page.get_by_role("row").filter(has_text=data["name"])

        def status_of(row):
            return row.get_by_label(f"Trạng thái của {data['name']}")

        try:
            page.goto(base + "/login")
            page.get_by_label("Email").fill(data["employer"])
            page.get_by_label("Mật khẩu", exact=False).first.fill(shared.PASSWORD)
            page.get_by_role("button", name="Đăng nhập", exact=True).click()
            page.wait_for_url(base + "/employer")

            row = applicant()
            expect(row).to_contain_text(data["title"])
            expect(status_of(row)).to_have_value("new")
            shared.step("the employer sees the candidate who applied to the posting")

            for status in ("reviewing", "shortlisted"):
                # wait for the API to accept the change, so the reload cannot overtake it
                with page.expect_response(lambda r: r.request.method == "PATCH" and "/employer/applications/" in r.url) as answer:
                    status_of(row).select_option(status)
                assert answer.value.ok, f"status {status}: {answer.value.status}"
                page.reload()
                row = applicant()
                expect(status_of(row)).to_have_value(status)
                mine = shared.call(api, "GET", "/me/applications?pageSize=50", None, data["seeker_token"])["items"]
                assert [a["status"] for a in mine if a["jobId"] == data["job_id"]] == [status], f"the candidate sees {mine}"
            shared.step("each status change survives a refresh and is what the candidate sees")

            row.get_by_role("button", name="Xem hồ sơ").click()
            dialog = page.get_by_role("dialog")
            expect(dialog.get_by_role("button", name="Tải CV", exact=True)).to_be_visible()
            check_dialog(dialog, data["seeker"])
            shared.step("the CV dialog has no demo text and no fake link")
            with page.expect_download() as download, page.expect_response(lambda r: r.url.endswith("/cv") and r.request.method == "GET") as answer:
                dialog.get_by_role("button", name="Tải CV", exact=True).click()
            sent = sent_name(answer.value.headers.get("content-disposition", ""))
            assert safe_name(sent), f"the API sends an unsafe file name: {sent!r}"
            assert safe_name(download.value.suggested_filename), f"the browser saves an unsafe file name: {download.value.suggested_filename!r}"
            assert shared.TOKEN in sent, f"not this candidate's file name: {sent!r}"
            received = Path(download.value.path()).read_bytes()
            assert received == CV, f"the downloaded CV differs: {len(received)} bytes, expected {len(CV)}"
            shared.step("the CV downloads under a safe name and is byte for byte the one uploaded")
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
            api, admin_email, admin_password = os.environ["E2E_API"], os.environ["E2E_ADMIN_EMAIL"], os.environ["E2E_ADMIN_PASSWORD"]
        else:
            api, admin_email, admin_password, process = shared.start_api(scratch)
        try:
            shared.Site.api = api
            server = ThreadingHTTPServer(("127.0.0.1", 0), partial(shared.Site, directory=str(shared.DIST)))
            threading.Thread(target=server.serve_forever, daemon=True).start()
            run(api, f"http://localhost:{server.server_address[1]}", prepare(api, admin_email, admin_password), ROOT / "test-results/applicants")
            print("applicants-e2e: OK")
        finally:
            if process:
                process.kill()


if __name__ == "__main__":
    main()
