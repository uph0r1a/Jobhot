#!/usr/bin/env python3
"""Reading style in a real browser (UI-03): line length, line spacing and wrapping of long text at phone and desktop widths.

UI-03 added the `reading` utility (docs/design/tokens.css: 68ch measure, line-height 1.75, overflow-wrap: anywhere) for long text. This opens the
built app (dist/) in headless Chromium and measures the REAL rendered text, line by line, on every screen that shows long free text:
  - the job description and the company blurb (/jobs/1, src/pages/JobDetail.tsx);
  - a contact message in the admin inbox (src/components/admin/MessagesTab.tsx);
  - a rating comment in the admin ratings tab (src/components/admin/RatingsTab.tsx).
(The applicant dialog has no long text: the application has no cover letter field.)
At a phone width (390 px) and a desktop width (1280 px) it proves, for each text:
  1. no line is longer than 75 characters (the usual 45-75 range for a comfortable measure; the design aims at 60-70);
  2. on desktop the full lines are not absurdly short either (median of the full lines >= 45 characters);
  3. the line-height is at least 1.5 times the font size, and the lines really are that far apart on the screen;
  4. nothing overflows sideways, even when the text contains a 200-character string with no spaces (a pasted link), and the page itself does not
     scroll sideways;
  5. the check can fail: with the `reading` class removed from the same element, at least one of the above is reported as broken.
Needs `npm run build` and `pip install playwright` with a Chromium. Without them it says so and exits 0; REQUIRE_BROWSER=1 (CI) makes that a failure.
"""
import json
import os
import statistics
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
PORT = 18097
MAX_CHARS = 75
MIN_MEDIAN_DESKTOP = 45
MIN_LINE_HEIGHT = 1.5
WIDTHS = {"phone": {"width": 390, "height": 844}, "desktop": {"width": 1280, "height": 800}}

PARAGRAPH = (
    "Chúng tôi đang tìm một lập trình viên có kinh nghiệm làm việc với các hệ thống web quy mô vừa, biết phối hợp với nhóm thiết kế và kiểm thử, "
    "chủ động trao đổi yêu cầu với khách hàng và sẵn sàng học công nghệ mới. Bạn sẽ tham gia thiết kế giao diện, viết mã sạch, rà soát mã của "
    "đồng nghiệp và cải thiện hiệu năng của sản phẩm đang chạy thật với hàng chục nghìn người dùng mỗi ngày. "
)
LINK = "https://example.test/" + "a" * 180  # a pasted link: no spaces to wrap at
# The link is in the first paragraph: the job description renders one <p> per paragraph, and the check measures the first one.
LONG = (PARAGRAPH * 2).strip() + " " + LINK + "\n\n" + PARAGRAPH.strip()
JOB = {
    "id": 1, "title": "Lập trình viên 1", "company": "Công ty 1", "logo": None, "location": "Hà Nội", "workType": "Toàn thời gian",
    "level": "Junior", "salary": "15 - 20 triệu", "deadline": "2099-12-31", "status": "active", "createdAt": "2026-12-01",
    "responsibilities": None, "quantity": 1, "gender": None, "experience": None, "categoryId": 1, "categoryIcon": None, "applicants": 0, "salaryMin": None, "salaryMax": None, "salaryCurrency": "VND", "companyVerified": False, "requiresCv": False, "isOpen": True, "daysLeft": None, "salaryNegotiable": False,
    "categoryName": "Công nghệ thông tin", "description": LONG, "requirements": "Yêu cầu\n" + PARAGRAPH, "benefits": "Quyền lợi",
    "companyInfo": {"website": None, "size": None, "field": None, "address": None, "description": LONG},
}
ADMIN = {
    "/api/v1/jobs/1": {"job": JOB, "relatedJobs": []},
    "/api/v1/admin/stats": {
        "totalJobs": 1, "openJobs": 1, "activeJobs": 1, "pendingJobs": 0, "totalUsers": 2, "totalEmployers": 1, "totalSeekers": 1, "totalCategories": 1,
        "totalApplications": 0, "categoryStats": [],
    },
    "/api/v1/admin/messages": {"items": [{"id": 1, "name": "Nguyễn Văn A", "email": "a@example.test", "message": LONG, "createdAt": "2026-12-10T08:00:00"}], "page": 1, "pageSize": 15, "total": 1},
    "/api/v1/admin/ratings/summary": {"count": 1, "average": 4, "distribution": [0, 0, 0, 1, 0]},
    "/api/v1/admin/ratings": {"items": [{"id": 1, "rating": 4, "comment": LONG, "createdAt": "2026-12-10T08:00:00"}], "page": 1, "pageSize": 15, "total": 1},
}


def skip(reason):
    print(f"reading-check: SKIPPED - {reason}")
    sys.exit(1 if os.environ.get("REQUIRE_BROWSER") == "1" else 0)


class Site(BaseHTTPRequestHandler):
    """dist/ with the SPA fallback, and a stub for the REST endpoints (/api/v1) that these screens read."""

    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith("/api/v1/"):
            body = ADMIN.get(path, {"items": [], "page": 1, "pageSize": 15, "total": 0})
            return self._send(200, "application/json", json.dumps(body).encode())
        target = (DIST / path.lstrip("/")).resolve()
        if path != "/" and target.is_file() and DIST in target.parents:
            kinds = {".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".json": "application/json"}
            return self._send(200, kinds.get(target.suffix, "application/octet-stream"), target.read_bytes())
        self._send(200, "text/html", (DIST / "app-shell.html").read_bytes())

    do_POST = do_GET

    def _send(self, status, kind, body):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


# Per rendered line: its characters, found by asking the browser where every character is.
MEASURE_JS = """(el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const lines = new Map();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.length; i++) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const rects = range.getClientRects();
            if (!rects.length) continue;
            const top = Math.round(rects[0].top);
            lines.set(top, (lines.get(top) || 0) + 1);
        }
    }
    const tops = [...lines.keys()].sort((a, b) => a - b);
    const style = getComputedStyle(el);
    const fontSize = parseFloat(style.fontSize);
    const lineHeight = style.lineHeight === 'normal' ? 1.2 * fontSize : parseFloat(style.lineHeight);
    const gaps = tops.slice(1).map((t, i) => t - tops[i]);
    return {
        counts: tops.map((t) => lines.get(t)),
        fontSize, lineHeight,
        minGap: gaps.length ? Math.min(...gaps) : null,
        overflowX: el.scrollWidth - el.clientWidth,
        pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
}"""


def problems(measure, width_name):
    """What is wrong with one measured text (an empty list means a comfortable reading text)."""
    found = []
    counts = measure["counts"]
    if len(counts) < 4:
        return [f"only {len(counts)} lines were found, the text is not long enough to judge"]
    longest = max(counts)
    if longest > MAX_CHARS:
        found.append(f"a line has {longest} characters (more than {MAX_CHARS})")
    full = counts[:-1]
    if width_name == "desktop" and statistics.median(full) < MIN_MEDIAN_DESKTOP:
        found.append(f"the median full line has only {statistics.median(full):.0f} characters (less than {MIN_MEDIAN_DESKTOP})")
    ratio = measure["lineHeight"] / measure["fontSize"]
    if ratio < MIN_LINE_HEIGHT:
        found.append(f"line-height is {ratio:.2f} times the font size (less than {MIN_LINE_HEIGHT})")
    if measure["minGap"] is not None and measure["minGap"] < measure["fontSize"] * MIN_LINE_HEIGHT - 1:
        found.append(f"lines are only {measure['minGap']} px apart on the screen")
    if measure["overflowX"] > 0:
        found.append(f"the text overflows its box by {measure['overflowX']} px")
    if measure["pageOverflowX"] > 0:
        found.append(f"the page scrolls sideways by {measure['pageOverflowX']} px")
    return found


def main():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        skip("playwright is not installed (pip install playwright; playwright install chromium)")
    if not (DIST / "index.html").is_file():
        skip("dist/ is missing; run `npm run build` first")

    server = ThreadingHTTPServer(("127.0.0.1", PORT), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{PORT}"
    failures, report = [], []

    def screens(page, route, tab=None):
        page.goto(f"{base}{route}", wait_until="networkidle")
        if tab:
            target = page.get_by_role("button", name=tab, exact=True).locator("visible=true")
            if target.count() == 0:  # on a phone the bottom bar keeps four sections and puts the rest behind "Khác" (more)
                page.get_by_role("button", name="Khác", exact=True).locator("visible=true").first.click()
                page.wait_for_timeout(300)
                target = page.get_by_role("button", name=tab, exact=True).locator("visible=true")
            target.first.click()
            page.wait_for_selector("p.reading", timeout=5000)
        page.wait_for_selector("p.reading", timeout=5000)
        page.wait_for_timeout(300)

    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch()
            except Exception as error:  # noqa: BLE001
                skip(f"Chromium cannot start ({type(error).__name__})")
            for width_name, viewport in WIDTHS.items():
                for label, route, tab, admin in (
                    ("job description", "/jobs/1", None, False),
                    ("inbox message", "/admin", "Liên hệ", True),
                    ("rating comment", "/admin", "Đánh giá", True),
                ):
                    context = browser.new_context(viewport=viewport, locale="vi-VN", reduced_motion="reduce")
                    context.add_init_script("localStorage.setItem('jobhot.consent', JSON.stringify({v: 1, diagnostics: false, at: '2026-01-01T00:00:00.000Z'}));")  # UI-14
                    if admin:
                        context.add_init_script("localStorage.setItem('signedIn', '1'); const __me = {id: 1, name: 'Quản trị', email: 'admin@example.com', role: 'admin', industry: null, company: null, avatar: null}; const __fetch = window.fetch.bind(window); window.fetch = (input, init) => String(input instanceof Request ? input.url : input).split('?')[0].endsWith('/api/v1/me') ? Promise.resolve(new Response(JSON.stringify(__me), {status: 200, headers: {'Content-Type': 'application/json'}})) : __fetch(input, init);")
                    page = context.new_page()
                    try:
                        screens(page, route, tab)
                    except Exception as error:  # noqa: BLE001
                        failures.append(f"{width_name} {label}: the screen did not show the text ({type(error).__name__})")
                        context.close()
                        continue
                    element = page.locator("p.reading").first.element_handle()  # a handle: it still points at the text after the class is removed
                    measure = element.evaluate(MEASURE_JS)
                    found = problems(measure, width_name)
                    for item in found:
                        failures.append(f"{width_name} {label}: {item}")
                    counts = measure["counts"]
                    report.append((width_name, label, max(counts), statistics.median(counts[:-1]) if len(counts) > 1 else 0, measure["lineHeight"] / measure["fontSize"], measure["overflowX"], len(counts)))
                    # negative control: the same element without the utility must be reported as broken
                    element.evaluate("(el) => el.classList.remove('reading')")
                    page.wait_for_timeout(100)
                    broken = problems(element.evaluate(MEASURE_JS), width_name)
                    if not broken:
                        failures.append(f"{width_name} {label}: negative control failed - the text without `reading` was not reported, so this check cannot see a problem")
                    context.close()
            browser.close()
    finally:
        server.shutdown()

    print("Real rendered text, line by line (headless Chromium):")
    print(f"  {'width':8s} {'text':16s} {'max chars':>9s} {'median':>7s} {'line-height':>11s} {'overflow':>8s} {'lines':>5s}")
    for width_name, label, longest, median, ratio, overflow, lines in report:
        print(f"  {width_name:8s} {label:16s} {longest:9d} {median:7.0f} {ratio:11.2f} {overflow:8d} {lines:5d}")
    if failures:
        print("\nreading-check: FAILED")
        for failure in failures:
            print("  -", failure)
        sys.exit(1)
    print("\nreading-check: OK - long text keeps a comfortable line length and spacing at phone and desktop widths.")


main()
