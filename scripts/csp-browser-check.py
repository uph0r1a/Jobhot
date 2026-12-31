#!/usr/bin/env python3
"""Load the built app in a real browser under the production Content-Security-Policy and fail on any violation (DEP-04, SEC-18).

scripts/check-csp.ts proves from the files that the build has no inline script/style; this proves what a browser does with it.
It starts deploy/Caddyfile for real (so the CSP is the one production sends, enforced, not report-only) in front of dist/ and a
stub API, opens every public route in headless Chromium, and fails when:
  * the browser reports a CSP violation (a `securitypolicyviolation` event or a "Refused to ..." console message),
  * a route renders nothing (a CSP-broken app is a white page),
  * the self-hosted fonts did not load, or the response carries no enforced CSP header,
  * a control fails: an injected inline script must be blocked and the policy must not allow unsafe-inline/unsafe-eval, otherwise the check proves nothing.
Needs: the `caddy` binary (PATH or CADDY_BIN), `npm run build`, and `pip install playwright` with a Chromium (`playwright install chromium`).
Without them it says so and exits 0; set REQUIRE_BROWSER=1 (CI does) to make that a failure. Nothing is written outside a temp folder.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import rest_stub

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
CADDYFILE = ROOT / "deploy" / "Caddyfile"
PORT, UPSTREAM_PORT, ADMIN_PORT = 18090, 18091, 18092
ROUTES = ["/", "/jobs", "/jobs/1", "/companies", "/about", "/contact", "/login", "/register", "/forgot-password", "/saved", "/no-such-page"]
EXTERNAL_LOGO = "https://logos.example.invalid/acme.png"  # img-src allows any https image; the browser must not block it
JOB = {"id": 1, "title": "Lập trình viên React", "company": "ACME", "logo": EXTERNAL_LOGO, "location": "Hà Nội", "workType": "Toàn thời gian", "level": "Junior",
       "salary": "15 - 25 triệu", "deadline": "2099-12-31", "status": "active", "createdAt": "2026-12-01", "categoryName": "Công nghệ thông tin", "description": "Mô tả"}

# every field the API sends: the app refuses a partial answer (TS-08), and the job page would show an error instead of the logo
JOB = {**rest_stub.job_dto(JOB), **JOB}

def skip(reason):
    print(f"csp-browser-check: SKIPPED - {reason}")
    sys.exit(1 if os.environ.get("REQUIRE_BROWSER") == "1" else 0)


class Stub(BaseHTTPRequestHandler):
    def _answer(self):
        # The REST API the app calls (src/lib/api.ts): /api/v1/jobs, /api/v1/jobs/{id}, /api/v1/categories. Anything else is an empty object.
        path = self.path.split("?")[0].rstrip("/")
        if path == "/api/v1/jobs":
            data = {"items": [JOB], "page": 1, "pageSize": 12, "total": 1}
        elif path.startswith("/api/v1/jobs/"):
            data = {"job": JOB, "relatedJobs": []}
        elif path == "/api/v1/stats":  # UI-07: the landing page's numbers strip
            data = {"jobs": 12, "companies": 4, "candidates": 30}
        elif path == "/api/v1/ratings/featured":  # UI-07: the testimonials section
            data = [{"id": 1, "rating": 5, "comment": "Tìm việc nhanh và dễ dùng.", "createdAt": "2026-12-01T08:00:00"}]
        elif path == "/api/v1/categories":
            data = {"items": [{"id": 1, "name": "Công nghệ thông tin", "icon": "code", "jobCount": 1}], "page": 1, "pageSize": 50, "total": 1}
        else:
            data = {}
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = do_PUT = do_DELETE = _answer

    def log_message(self, *args):
        pass


def main():
    caddy = os.environ.get("CADDY_BIN") or shutil.which("caddy")
    if not caddy:
        skip("no caddy binary (PATH or CADDY_BIN)")
    if not (DIST / "index.html").exists():
        skip("no dist/ build (run `npm run build`)")
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        skip("python package `playwright` is not installed")

    upstream = ThreadingHTTPServer(("127.0.0.1", UPSTREAM_PORT), Stub)
    threading.Thread(target=upstream.serve_forever, daemon=True).start()
    env = dict(os.environ, SITE_ADDRESS=f"http://127.0.0.1:{PORT}", API_UPSTREAM=f"127.0.0.1:{UPSTREAM_PORT}", WEB_ROOT=str(DIST), CADDY_ADMIN=f"127.0.0.1:{ADMIN_PORT}")
    env.pop("CSP_REPORT_ONLY", None)  # enforce, as production does
    env.pop("CSP_CONNECT_SRC", None)
    log = tempfile.TemporaryFile()
    proc = subprocess.Popen([caddy, "run", "--config", str(CADDYFILE), "--adapter", "caddyfile"], env=env, stdout=log, stderr=log)
    failures, reached_external = [], set()
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{PORT}/", timeout=1).read()
                break
            except OSError:
                if proc.poll() is not None:
                    log.seek(0)
                    sys.exit("caddy exited early:\n" + log.read().decode(errors="replace")[-2000:])
                time.sleep(0.2)
        else:
            sys.exit("caddy did not start")

        with sync_playwright() as p:
            try:
                browser = p.chromium.launch()
            except Exception as error:  # no browser installed
                skip(f"no Chromium for Playwright ({str(error).splitlines()[0][:100]})")
            context = browser.new_context(locale="vi-VN")
            context.add_init_script("window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.effectiveDirective + ' <- ' + (e.blockedURI || 'inline')));")

            def external(route):  # nothing leaves the sandbox; what reaches here is what the CSP let through
                url = route.request.url
                if url.startswith(f"http://127.0.0.1:{PORT}"):
                    return route.continue_()
                reached_external.add(url.split("/")[2])
                route.fulfill(status=200, content_type="image/png" if url.endswith(".png") else "text/html", body=b"")

            context.route("**/*", external)
            for path in ROUTES:
                page = context.new_page()
                messages = []
                page.on("console", lambda m, messages=messages: messages.append(m.text) if "Content Security Policy" in m.text or "Refused to" in m.text else None)
                response = page.goto(f"http://127.0.0.1:{PORT}{path}", wait_until="networkidle")
                page.wait_for_timeout(300)
                header = response.headers.get("content-security-policy", "") if response else ""
                if not header:
                    failures.append(f"{path}: no Content-Security-Policy header (is it enforced?)")
                violations = page.evaluate("window.__csp")
                if violations or messages:
                    failures.append(f"{path}: CSP violation(s): {violations or messages}")
                if page.evaluate("document.querySelector('#root')?.children.length ?? 0") == 0:
                    failures.append(f"{path}: nothing rendered (white page)")
                if path == "/" and page.evaluate("[...document.fonts].filter(f => f.status === 'loaded').length") == 0:
                    failures.append("/: no self-hosted font loaded")
                if path == "/contact" and not any("google.com" in host for host in reached_external):
                    failures.append("/contact: the Maps embed was blocked (frame-src)")
                print(f"  {'ok ' if not (violations or messages) else 'BAD'} {path}")
                page.close()

            # Controls: the policy must really be enforced in this browser, or the zero above means nothing.
            page = context.new_page()
            page.goto(f"http://127.0.0.1:{PORT}/about", wait_until="networkidle")
            page.evaluate("const s = document.createElement('script'); s.textContent = 'window.__ran = true'; document.body.appendChild(s)")
            if page.evaluate("window.__ran === true"):
                failures.append("control: an injected inline script ran - the CSP is not enforced")
            # (eval() cannot be probed from here: Playwright's evaluate runs outside the page's policy. The header check below covers it.)
            policy = urllib.request.urlopen(f"http://127.0.0.1:{PORT}/about").headers.get("Content-Security-Policy", "")
            if "unsafe-eval" in policy or "unsafe-inline" in policy:
                failures.append(f"control: the policy allows unsafe-eval/unsafe-inline: {policy}")
            if not page.evaluate("window.__csp.length >= 1"):
                failures.append("control: the browser reported no violation for the injected script")
            browser.close()
        if not any("logos.example.invalid" in host for host in reached_external):
            failures.append("the company logo (any https image) was blocked by img-src")
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        upstream.shutdown()

    if failures:
        print("csp-browser-check: FAILED")
        for failure in failures:
            print("  -", failure)
        sys.exit(1)
    print(f"csp-browser-check: OK - {len(ROUTES)} routes loaded under the enforced production CSP with no violation; controls blocked as expected.")


main()
