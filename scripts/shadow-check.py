#!/usr/bin/env python3
"""Shadow check in a real browser (UI-19): the dialog, account menu and toast shadows after they moved into design tokens.

Opens the built app (dist/) in headless Chromium against a stub API and, in the light and the dark theme, for each of the three surfaces:
  1. the element's computed box-shadow is exactly the value documented in docs/design/tokens.css (so the utility resolves to the token);
  2. that value equals what the token variable itself computes to (utility and variable cannot drift apart);
  3. the shadow is really painted: the pixels in the band around the element differ from the same screenshot with box-shadow forced to none.
There is no "before" screenshot to diff against (the pre-token values are not in the repo), so this proves the result, not the change.
Needs `npm run build` and `pip install playwright pillow` with a Chromium. Without them it says so and exits 0; REQUIRE_BROWSER=1 (CI) makes that a failure.
"""
import io
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import rest_stub

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
PORT = 18096
JOB = {"id": 1, "title": "Lập trình viên", "company": "Công ty 1", "logo": None, "location": "Hà Nội", "work_type": "Toàn thời gian", "level": "Junior",
       "deadline": "2099-12-31", "status": "active", "created_at": "2026-12-01", "category_name": "Công nghệ thông tin", "description": "Mô tả", "related_jobs": []}

# computed box-shadow strings as Chromium prints them
EXPECTED = {
    "light": {
        "dialog": "rgba(26, 20, 16, 0.45) 0px 24px 64px -24px",
        "menu": "rgba(26, 20, 16, 0.4) 0px 24px 48px -24px",
        "toast": "rgba(26, 20, 16, 0.5) 0px 12px 32px -16px",
    },
    "dark": {
        "dialog": "rgba(0, 0, 0, 0.7) 0px 24px 64px -24px",
        "menu": "rgba(0, 0, 0, 0.65) 0px 24px 48px -24px",
        "toast": "rgba(0, 0, 0, 0.75) 0px 12px 32px -16px",
    },
}
TOKEN = {"dialog": "--shadow-sheet", "menu": "--shadow-menu", "toast": "--shadow-toast"}


def skip(reason):
    print(f"shadow-check: SKIPPED - {reason}")
    sys.exit(1 if os.environ.get("REQUIRE_BROWSER") == "1" else 0)


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith("/api/v1/"):
            body = rest_stub.reply(path, [JOB])
            return self._send(200 if body is not None else 204, "application/json", b"" if body is None else json.dumps(body).encode())
        target = (DIST / path.lstrip("/")).resolve()
        if path != "/" and target.is_file() and DIST in target.parents:
            kind = {".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".json": "application/json"}.get(target.suffix, "application/octet-stream")
            return self._send(200, kind, target.read_bytes())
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


def inspect(page, selector, token, theme, name, failures, report):
    from PIL import Image, ImageChops

    element = page.locator(selector).first
    element.wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(400)  # let animate-pop / animate-sheet finish
    info = page.evaluate(
        r"""([sel, token]) => {
            const el = document.querySelector(sel);
            const probe = document.createElement('div');
            probe.style.boxShadow = `var(${token})`;
            document.body.appendChild(probe);
            const fromToken = getComputedStyle(probe).boxShadow;
            probe.remove();
            const rect = el.getBoundingClientRect();
            const layers = getComputedStyle(el).boxShadow.split(/,(?![^(]*\))/).map(s => s.trim()).filter(s => !/^rgba\(0, 0, 0, 0\) 0px 0px 0px 0px$/.test(s));  // Tailwind prepends empty ring layers
            return { actual: layers.join(', '), fromToken, rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height } };
        }""",
        [selector, token],
    )
    expected = EXPECTED[theme][name]
    if info["actual"] != expected:
        failures.append(f"{theme} {name}: computed box-shadow '{info['actual']}', expected '{expected}'")
    if info["actual"] != info["fromToken"]:
        failures.append(f"{theme} {name}: '{info['actual']}' differs from var({token}) = '{info['fromToken']}'")

    viewport = page.viewport_size
    pad = 90
    r = info["rect"]
    clip = {
        "x": max(0, r["x"] - pad), "y": max(0, r["y"] - pad),
        "width": min(viewport["width"], r["x"] + r["w"] + pad) - max(0, r["x"] - pad),
        "height": min(viewport["height"], r["y"] + r["h"] + pad) - max(0, r["y"] - pad),
    }
    with_shadow = Image.open(io.BytesIO(page.screenshot(clip=clip))).convert("RGB")
    page.evaluate("(sel) => { document.querySelector(sel).style.boxShadow = 'none'; }", selector)
    page.wait_for_timeout(100)
    without = Image.open(io.BytesIO(page.screenshot(clip=clip))).convert("RGB")
    bbox = ImageChops.difference(with_shadow, without).getbbox()
    if bbox is None:
        failures.append(f"{theme} {name}: removing the shadow changed no pixel (it is not painted)")
    report.append(f"{theme:5} {name:7} {info['actual']}  painted: {'yes' if bbox else 'NO'}")


def main():
    if not (DIST / "index.html").is_file():
        skip("dist/ is missing (run npm run build)")
    try:
        from playwright.sync_api import sync_playwright
        import PIL  # noqa: F401
    except ImportError:
        skip("playwright / pillow are not installed")

    server = ThreadingHTTPServer(("127.0.0.1", PORT), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    failures, report = [], []
    base = f"http://127.0.0.1:{PORT}"
    session = {"role": "user", "name": "Nguyễn Văn An", "email": "an@example.com", "rememberMe": "true"}

    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as error:  # no Chromium installed
            skip(f"Chromium cannot start ({str(error).splitlines()[0]})")
        for theme in ("light", "dark"):
            context = browser.new_context(viewport={"width": 1280, "height": 800}, color_scheme=theme, locale="vi-VN")
            context.add_init_script("localStorage.setItem('jobhot.consent', JSON.stringify({v: 1, diagnostics: false, at: '2026-01-01T00:00:00.000Z'}));")  # UI-14
            context.add_init_script("localStorage.setItem('signedIn', '1'); localStorage.setItem('rememberMe', 'true'); const __me = %s; const __fetch = window.fetch.bind(window); window.fetch = (input, init) => String(input instanceof Request ? input.url : input).split('?')[0].endsWith('/api/v1/me') ? Promise.resolve(new Response(JSON.stringify(__me), {status: 200, headers: {'Content-Type': 'application/json'}})) : __fetch(input, init);" % json.dumps({"id": 1, "name": session["name"], "email": session["email"], "role": session["role"], "industry": None, "company": None, "avatar": None}))
            page = context.new_page()

            page.goto(base + "/", wait_until="networkidle")
            page.locator("button[aria-controls='account-menu']").click()
            inspect(page, "#account-menu", TOKEN["menu"], theme, "menu", failures, report)

            page.goto(base + "/jobs/1", wait_until="networkidle")
            page.locator("button[aria-pressed]").first.click() if page.locator("button[aria-pressed]").count() else page.get_by_role("button", name="Lưu").first.click()
            inspect(page, "[class*='--shadow-toast']", TOKEN["toast"], theme, "toast", failures, report)

            sheet = browser.new_context(viewport={"width": 390, "height": 800}, color_scheme=theme, locale="vi-VN")
            sheet.add_init_script("localStorage.setItem('jobhot.consent', JSON.stringify({v: 1, diagnostics: false, at: '2026-01-01T00:00:00.000Z'}));")  # UI-14
            sheet_page = sheet.new_page()
            sheet_page.goto(base + "/jobs", wait_until="networkidle")
            sheet_page.locator("main button:has-text('Bộ lọc'), button:has-text('Lọc')").first.click()
            inspect(sheet_page, "dialog[open]", TOKEN["dialog"], theme, "dialog", failures, report)
            sheet.close()
            context.close()
        browser.close()
    server.shutdown()

    print("\n".join(report))
    if failures:
        print("\nshadow-check: FAILED")
        print("\n".join(" - " + f for f in failures))
        sys.exit(1)
    print("\nshadow-check: OK (3 surfaces x 2 themes)")


if __name__ == "__main__":
    main()
