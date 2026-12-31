#!/usr/bin/env python3
"""NEW-134: what a person changes on the account screens is still there after a reload. Real browser, real ASP.NET API, seeded MariaDB, no
fetch mock.

A candidate saves and unsaves a job, applies, reads Saved and Applications, and edits their profile and CV; an employer edits the Company tab.
Every change is checked after a reload and again straight from the API, and any API answer of 400 or above (or a request that never got one)
fails the run. Run it like moderation-e2e.py, whose server, API start-up and registration it uses (E2E_API also needs E2E_ADMIN_EMAIL and
E2E_ADMIN_PASSWORD). It writes rows: use a scratch database only.

    JOBHOT_TEST_DB='Server=127.0.0.1;Database=jobhot;User ID=...;Password=...;CharSet=utf8mb4' python3 scripts/persistence-e2e.py
"""
import datetime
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

CV_NAME = f"cv-{shared.TOKEN}.pdf"
CV = b"%PDF-1.4\n% JobHot NEW-134 " + shared.TOKEN.encode() + b"\n%%EOF\n"


def prepare(api, admin_email, admin_password):
    """An approved posting, its employer and a candidate who has not touched anything yet."""
    company = f"Công ty Lưu Trữ {shared.TOKEN}"
    employer = shared.register(api, "employer", "Nhà tuyển dụng kiểm thử", company=company)
    employer_token = shared.complete_company(api, employer, company)
    title = f"Vị trí cần lưu {shared.TOKEN}"
    posting = {"title": title, "description": "Tin dùng cho kiểm thử lưu dữ liệu.", "location": "Hà Nội", "workType": "Full-time", "level": "Nhân viên",
               "quantity": 1, "deadline": (datetime.date.today() + datetime.timedelta(days=30)).isoformat()}
    job_id = shared.call(api, "POST", "/employer/jobs", posting, employer_token)["id"]
    admin_token = shared.call(api, "POST", "/auth/login", {"email": admin_email, "password": admin_password})["accessToken"]
    shared.call(api, "POST", f"/admin/jobs/{job_id}/approve", None, admin_token)
    seeker = shared.register(api, "user", f"Ứng viên {shared.TOKEN}")
    seeker_token = shared.call(api, "POST", "/auth/login", {"email": seeker, "password": shared.PASSWORD})["accessToken"]
    return {"employer": employer, "employer_token": employer_token, "seeker": seeker, "seeker_token": seeker_token, "job_id": job_id, "title": title}


def watch(context, failures):
    """Every API answer of 400 or above, and every API request that got none, is recorded."""
    def answered(response):
        if "/api/" in response.url and response.status >= 400:
            failures.append(f"{response.status} {response.request.method} {response.url}")

    def failed(request):
        # a page that navigates away cancels its own reads; only that is not a failure
        if "/api/" in request.url and not (request.method == "GET" and "ERR_ABORTED" in (request.failure or "")):
            failures.append(f"no answer ({request.failure}) {request.method} {request.url}")

    context.on("response", answered)
    context.on("requestfailed", failed)


def sign_in(page, base, email, home):
    page.goto(base + "/login")
    page.get_by_label("Email").fill(email)
    page.get_by_label("Mật khẩu", exact=False).first.fill(shared.PASSWORD)
    page.get_by_role("button", name="Đăng nhập", exact=True).click()
    page.wait_for_url(base + home)
    page.wait_for_load_state("networkidle")


def write(page, method, path, action):
    """Does the action and waits for the API to accept it, so a reload cannot overtake the write."""
    with page.expect_response(lambda r: r.request.method == method and re.search(path, r.url)) as answer:
        action()
    assert answer.value.ok, f"{method} {path}: {answer.value.status}"


def reload(page):
    page.reload()
    page.wait_for_load_state("networkidle")


def candidate(page, base, api, data):
    token, job_id, title = data["seeker_token"], data["job_id"], data["title"]

    def saved_ids():
        return [item["jobId"] for item in shared.call(api, "GET", "/me/saved-jobs?pageSize=50", None, token)["items"]]

    def open_job():
        page.goto(f"{base}/jobs/{job_id}")
        page.wait_for_load_state("networkidle")

    def open_saved():
        page.goto(base + "/saved")
        page.wait_for_load_state("networkidle")

    save = lambda: page.get_by_role("button", name=re.compile("^Lưu việc làm")).first
    saved = lambda: page.get_by_role("button", name=re.compile("^(Đã lưu|Bỏ lưu việc làm)")).first

    open_job()
    write(page, "PUT", r"/saved-jobs", lambda: save().click())
    reload(page)
    expect(saved()).to_have_attribute("aria-pressed", "true")
    assert saved_ids() == [job_id], saved_ids()
    open_saved()
    expect(page.get_by_text(title).first).to_be_visible()
    shared.step("a saved job is on the job page and in Saved after a reload")

    write(page, "DELETE", r"/saved-jobs", lambda: page.get_by_role("button", name=re.compile("^Bỏ lưu")).first.click())
    reload(page)
    expect(page.get_by_text(title)).to_have_count(0)
    assert saved_ids() == [], saved_ids()
    open_job()
    expect(save()).to_have_attribute("aria-pressed", "false")
    shared.step("an unsaved job stays unsaved")

    write(page, "PUT", r"/saved-jobs", lambda: save().click())

    page.get_by_role("button", name="Ứng tuyển ngay").first.click()
    write(page, "POST", rf"/jobs/{job_id}/applications", lambda: page.get_by_role("button", name="Gửi đơn ứng tuyển").click())
    reload(page)
    expect(page.get_by_role("button", name="Đã ứng tuyển").first).to_be_disabled()
    page.goto(base + "/applications")
    page.wait_for_load_state("networkidle")
    reload(page)
    expect(page.get_by_role("heading", name=title)).to_be_visible()
    open_saved()
    reload(page)
    expect(page.get_by_text(title).first).to_be_visible()
    shared.step("the application and the saved job are both still listed after a reload")

    page.goto(base + "/account")
    page.wait_for_load_state("networkidle")
    values = {"Họ và tên": f"Ứng viên Đã Sửa {shared.TOKEN}", "Số điện thoại": "0912345678", "Địa chỉ": "12 Phố Huế, Hà Nội",
              "Vị trí mong muốn": "Kỹ sư kiểm thử", "Kỹ năng": "Playwright, SQL", "Giới thiệu bản thân": "Đoạn giới thiệu sau khi sửa."}
    for label, value in values.items():
        page.get_by_label(label, exact=False).first.fill(value)
    page.get_by_label("Chọn file CV").set_input_files({"name": CV_NAME, "mimeType": "application/pdf", "buffer": CV})
    with page.expect_response(lambda r: r.request.method == "PUT" and r.url.endswith("/me/profile")) as profile:
        with page.expect_response(lambda r: r.request.method == "PUT" and r.url.endswith("/me/cv")) as upload:
            page.get_by_role("button", name="Lưu thay đổi").click()
    assert upload.value.ok and profile.value.ok, f"cv {upload.value.status}, profile {profile.value.status}"
    page.wait_for_load_state("networkidle")
    reload(page)
    for label, value in values.items():
        expect(page.get_by_label(label, exact=False).first).to_have_value(value)
    expect(page.get_by_text(CV_NAME).first).to_be_visible()
    stored = shared.call(api, "GET", "/me/profile", None, token)
    assert stored["fullName"] == values["Họ và tên"] and stored["cvName"] == CV_NAME, stored
    shared.step("the profile and the CV are still there after a reload")


def employer(page, base, api, data):
    def company_tab():
        page.get_by_role("button", name=re.compile("^Thông tin công ty$|^Công ty$")).first.click()
        expect(page.get_by_label("Tên công ty")).to_be_visible()

    company_tab()
    values = {"Website": "https://vi-du.example.com", "Số điện thoại": "02438250000", "Địa chỉ": "34 Lý Thường Kiệt, Hà Nội",
              "Mô tả công ty": f"Mô tả công ty sau khi sửa {shared.TOKEN}."}
    for label, value in values.items():
        page.get_by_label(label, exact=False).first.fill(value)
    write(page, "PUT", r"/employer/company$", lambda: page.get_by_role("button", name="Lưu thay đổi").click())
    page.wait_for_load_state("networkidle")
    reload(page)
    company_tab()
    for label, value in values.items():
        expect(page.get_by_label(label, exact=False).first).to_have_value(value)
    stored = shared.call(api, "GET", "/employer/company", None, data["employer_token"])
    assert stored["website"] == values["Website"] and stored["address"] == values["Địa chỉ"], stored
    shared.step("the Company tab is still there after a reload")


def run(api, base, data, shots):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(**({"executable_path": os.environ["E2E_CHROMIUM"]} if os.environ.get("E2E_CHROMIUM") else {}))
        failures = []
        try:
            for who, journey, email, home in (("candidate", candidate, data["seeker"], "/jobs"), ("employer", employer, data["employer"], "/employer")):
                context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="vi-VN")
                context.add_init_script(shared.CONSENT)
                context.set_default_timeout(15_000)
                watch(context, failures)
                page = context.new_page()
                try:
                    sign_in(page, base, email, home)
                    journey(page, base, api, data)
                except Exception:
                    shots.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(shots / f"{who}.png"), full_page=True)
                    print(f"--- {who} at {page.url}; screenshot {shots / f'{who}.png'}; failed requests: {failures}", file=sys.stderr)
                    raise
                context.close()
            assert not failures, "API requests failed:\n" + "\n".join(failures)
            shared.step("no API request answered 4xx or 5xx")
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
            run(api, f"http://localhost:{server.server_address[1]}", prepare(api, admin_email, admin_password), ROOT / "test-results/persistence")
            print("persistence-e2e: OK")
        finally:
            if process:
                process.kill()


if __name__ == "__main__":
    main()
