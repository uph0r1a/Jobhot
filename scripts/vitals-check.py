#!/usr/bin/env python3
"""Core Web Vitals on a throttled mid-range phone (UI-17): LCP < 2.5 s, CLS < 0.1, INP < 200 ms.

Opens the built app (dist/) in headless Chromium against a stub API, with a mid-range phone profile:
  - 360x800 viewport at 2x, touch, mobile user agent;
  - CPU throttled 4x and the network set to Lighthouse's "slow 4G" (1.6 Mbit/s down, 750 kbit/s up, 150 ms round trip), applied to every request, the API included;
  - a cold cache for every run, assets served gzip-compressed (as Caddy does), the API answering after 120 ms, logos as 256 px JPEGs like the ones the registration form produces.
For each route it loads the page (3 runs), reads LCP (and which element it was), CLS (the largest 5 s session window, as the web-vitals library does) and the bytes that had to
arrive; then it taps and types (the route's own interactions) and reads INP (the slowest interaction, from the Event Timing API). The page FAILS when the median LCP, the worst CLS
or the worst INP is over the limit. `VITALS_JSON=path` also writes the numbers.

What this does and does not prove: the throttling is applied to THIS machine's CPU, which is not calibrated to a real phone (Lighthouse calibrates against a Moto G Power; this
does not). The numbers are good for catching regressions and for comparing before and after; a real mid-range phone is the final word (TEST.md, UI-17).
Needs `npm run build` and `pip install playwright` with a Chromium. Without them it says so and exits 0; REQUIRE_BROWSER=1 (CI) makes that a failure.
"""
import gzip
import io
import json
import os
import statistics
import sys
import threading
import time
from urllib.parse import parse_qs, urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import rest_stub

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
PORT = 18098
LCP_MAX, CLS_MAX, INP_MAX = (float(os.environ.get(k, v)) for k, v in (("LCP_MAX", 2500), ("CLS_MAX", 0.1), ("INP_MAX", 200)))
RUNS = int(os.environ.get("VITALS_RUNS", "3"))
API_DELAY = 0.12

PHONE = {"viewport": {"width": 360, "height": 800}, "device_scale_factor": 2, "is_mobile": True, "has_touch": True, "locale": "vi-VN",
         "user_agent": "Mozilla/5.0 (Linux; Android 13; moto g power) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"}
CPU_RATE = 4
NETWORK = {"offline": False, "latency": 150, "downloadThroughput": int(1.6 * 1024 * 1024 / 8), "uploadThroughput": int(750 * 1024 / 8)}

LOGOS = 6
JOB_COUNT = int(os.environ.get("VITALS_JOBS", "12"))  # a bigger site: VITALS_JOBS=300
JOBS = [{"id": n, "title": f"Lập trình viên Frontend {n}", "company": f"Công ty Ánh Dương {n}", "logo": f"/api/v1/avatars/logo{n}" if n <= LOGOS else None, "location": "Hà Nội",
         "work_type": "Toàn thời gian", "level": "Junior", "salary": "15 - 25 triệu", "deadline": "2099-12-31", "status": "active", "created_at": "2026-12-01",
         "category_name": "Công nghệ thông tin", "description": "Xây dựng giao diện web.\nYêu cầu: React, TypeScript.\n" * 6, "related_jobs": []} for n in range(1, JOB_COUNT + 1)]
CATEGORIES = [{"label": "Công nghệ thông tin", "icon": "code", "count": 8}, {"label": "Kinh doanh", "icon": "briefcase", "count": 4}, {"label": "Kế toán", "icon": "calculator", "count": 3}]

# route -> interactions (each a (kind, selector, text) tuple; a missing element is skipped, not an error)
ROUTES = {
    "/": [("tap", "input[type=search]", None), ("type", None, "kế toán"), ("tap", "button:has-text('Tìm việc')", None)],
    "/jobs": [("tap", "#mobile-keyword", None), ("type", None, "lập trình"), ("tap", "button:has-text('Lọc')", None), ("key", None, "Escape")],
    "/jobs/1": [("tap", "button[aria-pressed]:visible", None), ("tap", "button:has-text('Ứng tuyển ngay'):visible", None), ("key", None, "Escape")],
}

OBSERVERS = """
window.__v = { lcp: null, lcpEl: null, shifts: [], inter: {} };
new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__v.lcp = e.startTime; window.__v.lcpEl = { tag: e.element ? e.element.tagName.toLowerCase() : '?', url: e.url || '', size: e.size, text: e.element ? (e.element.textContent || '').trim().slice(0, 40) : '' }; } }).observe({ type: 'largest-contentful-paint', buffered: true });
new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__v.shifts.push([e.startTime, e.value, (e.sources || []).map((x) => x.node ? (x.node.tagName.toLowerCase() + '.' + String(x.node.className || '').split(' ').slice(0, 3).join('.')) : '?').join(' | ').slice(0, 160)]); }).observe({ type: 'layout-shift', buffered: true });
new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) window.__v.inter[e.interactionId] = Math.max(window.__v.inter[e.interactionId] || 0, e.duration); }).observe({ type: 'event', durationThreshold: 16, buffered: true });
"""


def skip(reason):
    print(f"vitals-check: SKIPPED - {reason}")
    sys.exit(1 if os.environ.get("REQUIRE_BROWSER") == "1" else 0)


def logo_jpeg():
    try:
        from PIL import Image, ImageDraw
        image = Image.new("RGB", (256, 256), (194, 65, 12))
        draw = ImageDraw.Draw(image)
        for i in range(0, 256, 14):
            draw.line([(i, 0), (256 - i, 256)], fill=(255, 248, 240), width=3)
        out = io.BytesIO()
        image.save(out, "JPEG", quality=80)
        return out.getvalue()
    except ImportError:
        return b"\xff\xd8\xff\xd9"


LOGO = logo_jpeg()
TYPES = {".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".json": "application/json", ".ico": "image/x-icon", ".html": "text/html"}
COMPRESSIBLE = {".js", ".css", ".svg", ".json", ".html", ".ico"}


class Site(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith("/api/v1/avatars/"):
            return self._send(200, "image/jpeg", LOGO, {"Cache-Control": "public, max-age=31536000, immutable"})
        if path.startswith("/api/v1/"):
            time.sleep(API_DELAY)
            if path == "/api/v1/jobs":  # paged like the real API: the stub's own reply ignores page and pageSize
                query = parse_qs(urlsplit(self.path).query)
                size = max(1, min(100, int(query.get("pageSize", ["100"])[0])))
                page = max(1, int(query.get("page", ["1"])[0]))
                body = {"items": [rest_stub.job_dto(j) for j in JOBS[(page - 1) * size: page * size]], "page": page, "pageSize": size, "total": len(JOBS)}
            else:
                body = rest_stub.reply(path, JOBS, CATEGORIES)
            return self._send(200 if body is not None else 204, "application/json", b"" if body is None else json.dumps(body).encode())
        target = (DIST / path.lstrip("/")).resolve()
        if path != "/" and target.is_file() and DIST in target.parents:
            headers = {"Cache-Control": "public, max-age=31536000, immutable"} if path.startswith("/assets/") else {}
            return self._send(200, TYPES.get(target.suffix, "application/octet-stream"), target.read_bytes(), headers, compress=target.suffix in COMPRESSIBLE)
        # FEAT-33: as in production, a prerendered page is served as its own file; every other route gets the empty shell.
        page = DIST / path.strip("/") / "index.html"
        page = page if page.is_file() and DIST in page.resolve().parents else DIST / "app-shell.html"
        self._send(200, "text/html", page.read_bytes(), {"Cache-Control": "public, max-age=0, must-revalidate"}, compress=True)

    do_POST = do_GET

    def _send(self, status, kind, body, headers=None, compress=False):
        if compress and "gzip" in self.headers.get("Accept-Encoding", ""):
            body = gzip.compress(body, 6)
            headers = {**(headers or {}), "Content-Encoding": "gzip"}
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def cls_of(shifts):
    """The largest session window: shifts less than 1 s apart, a window at most 5 s long (web-vitals' definition)."""
    best = current = 0.0
    first = last = None
    for time_ms, value, *_ in shifts:
        if first is not None and (time_ms - last > 1000 or time_ms - first > 5000):
            current, first = 0.0, None
        if first is None:
            first = time_ms
        current += value
        last = time_ms
        best = max(best, current)
    return best


def interact(page, steps):
    # A first-time visitor answers the privacy notice before anything else (it sits over the bottom of the page); LCP and CLS above were measured with it showing.
    notice = page.locator("[data-consent-banner] button:has-text('Chỉ dùng phần cần thiết')")
    if notice.count():
        notice.first.tap(timeout=5000)
        page.wait_for_timeout(350)
    for kind, selector, text in steps:
        try:
            if kind == "tap":
                page.locator(selector).first.tap(timeout=5000)
            elif kind == "type":
                page.keyboard.type(text, delay=60)
            elif kind == "key":
                page.keyboard.press(text)
        except Exception as error:  # noqa: BLE001 - an element this route does not have is skipped
            if os.environ.get("VITALS_VERBOSE") == "1":
                print(f"           skipped {kind} {selector}: {str(error).splitlines()[0][:100]}")
            continue
        page.wait_for_timeout(350)


def one_run(browser, route):
    context = browser.new_context(**PHONE)
    context.add_init_script(OBSERVERS)
    page = context.new_page()
    cdp = context.new_cdp_session(page)
    cdp.send("Network.enable")
    cdp.send("Network.emulateNetworkConditions", NETWORK)
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": CPU_RATE})
    page.goto(f"http://127.0.0.1:{PORT}{route}", wait_until="load", timeout=60000)
    try:
        page.wait_for_load_state("networkidle", timeout=30000)
    except Exception:  # noqa: BLE001
        pass
    page.wait_for_timeout(1500)
    loaded = page.evaluate("() => ({ lcp: window.__v.lcp, lcpEl: window.__v.lcpEl, shifts: window.__v.shifts })")
    resources = page.evaluate("() => performance.getEntriesByType('resource').map(r => [r.name.split('?')[0].replace(location.origin, ''), r.initiatorType, r.transferSize || 0, Math.round(r.responseEnd)])")
    cls_load = cls_of(loaded["shifts"])
    interact(page, ROUTES[route])
    page.wait_for_timeout(600)
    after = page.evaluate("() => ({ shifts: window.__v.shifts, inter: Object.values(window.__v.inter) })")
    context.close()
    return {"lcp": loaded["lcp"], "lcpEl": loaded["lcpEl"], "cls_load": cls_load, "cls": cls_of(after["shifts"]), "inp": max(after["inter"], default=0), "interactions": len(after["inter"]),
            "shifts": after["shifts"], "bytes": sum(r[2] for r in resources if r[3] <= (loaded["lcp"] or 1e9)), "resources": resources}


def main():
    if not (DIST / "index.html").is_file():
        skip("dist/ is missing (run npm run build)")
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        skip("playwright is not installed")
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    failures, report = [], {}
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as error:  # noqa: BLE001
            skip(f"Chromium cannot start ({str(error).splitlines()[0]})")
        for route in ROUTES:
            runs = [one_run(browser, route) for _ in range(RUNS)]
            lcps = [r["lcp"] for r in runs if r["lcp"] is not None]
            lcp = statistics.median(lcps) if lcps else None
            cls = max(r["cls"] for r in runs)
            inp = max(r["inp"] for r in runs)
            interactions = min(r["interactions"] for r in runs)
            kb = statistics.median(r["bytes"] for r in runs) / 1024
            element = next((r["lcpEl"] for r in runs if r["lcpEl"]), None)
            report[route] = {"lcp_ms": lcp, "lcp_runs": lcps, "cls": cls, "cls_load": max(r["cls_load"] for r in runs), "inp_ms": inp, "interactions": interactions, "kb_before_lcp": round(kb), "lcp_element": element}
            lcp_text = "none" if lcp is None else f"{lcp:.0f} ms"
            print(f"{route:8} LCP {lcp_text:>8} (runs {', '.join(f'{v:.0f}' for v in lcps)})  CLS {cls:.3f}  INP {inp:.0f} ms ({interactions} interactions)  {kb:.0f} KB before LCP  LCP element: {element}")
            if lcp is None:
                failures.append(f"{route}: no LCP was reported")
            elif lcp > LCP_MAX:
                failures.append(f"{route}: LCP {lcp:.0f} ms > {LCP_MAX:.0f} ms")
            if cls > CLS_MAX:
                failures.append(f"{route}: CLS {cls:.3f} > {CLS_MAX}")
            if inp > INP_MAX:
                failures.append(f"{route}: INP {inp:.0f} ms > {INP_MAX:.0f} ms")
            if interactions < 2:
                failures.append(f"{route}: only {interactions} interactions were measured (the route's interaction script no longer finds its controls)")
            if os.environ.get("VITALS_VERBOSE") == "1":
                for at, value, sources in runs[0]["shifts"]:
                    print(f"           shift {value:.3f} at {at:.0f} ms: {sources}")
                for name, kind, size, end in sorted(runs[0]["resources"], key=lambda r: r[3]):
                    print(f"           {end:6} ms {size / 1024:7.1f} KB  {kind:8} {name}")
        browser.close()
    server.shutdown()
    if os.environ.get("VITALS_JSON"):
        Path(os.environ["VITALS_JSON"]).write_text(json.dumps(report, indent=2, ensure_ascii=False))
    if failures:
        print(f"vitals-check: {len(failures)} over the limit (LCP < {LCP_MAX:.0f} ms, CLS < {CLS_MAX}, INP < {INP_MAX:.0f} ms)")
        for line in failures:
            print("  " + line)
        sys.exit(1)
    print(f"vitals-check: every route is inside LCP < {LCP_MAX:.0f} ms, CLS < {CLS_MAX}, INP < {INP_MAX:.0f} ms on the throttled phone")


if __name__ == "__main__":
    main()
