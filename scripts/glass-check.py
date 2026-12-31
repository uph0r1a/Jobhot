#!/usr/bin/env python3
"""Glass safety checks in a real browser (DES-08, docs/design/direction.md section 7).

The `glass` utility (docs/design/tokens.css) is allowed on floating chrome only: the header, the mobile bottom navigation and the
sticky apply bar. This opens the built app (dist/) in headless Chromium with a phone profile and proves:
  1. solid fallback with `prefers-reduced-transparency: reduce`: opaque background, no backdrop-filter;
  2. solid fallback without backdrop-filter support (the @supports block of the built CSS is made unsatisfiable): near-opaque background, no filter;
  3. contrast: the text and icons inside every glass element, measured on the real rendered pixels, stay >= 4.5:1 (icons >= 3:1) over the worst
     backgrounds a page can put behind floating chrome (black, the ink band of the footer, the ember accent, white) - in the glass state and in both fallbacks;
  4. scroll cost (informational, not a pass/fail gate): frame times while scrolling the job list with the glass on and off, with the CPU throttled 4x.
     Headless Chromium has no GPU and draws in software, so this shows the RELATIVE cost of the blur; it is not a phone measurement.
Needs `npm run build` and `pip install playwright pillow` with a Chromium. Without them it says so and exits 0; REQUIRE_BROWSER=1 (CI) makes that a failure.
"""
import io
import json
import os
import statistics
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import rest_stub

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
PORT = 18095
WORST_BACKDROPS = {"black": "#000000", "ink band": "#1A1410", "ember": "#FF5A1F", "white": "#FFFFFF"}
TEXT_MIN, ICON_MIN = 4.5, 3.0  # WCAG 1.4.3 and 1.4.11
UNSUPPORTED = "(-jh-no-such-property:1)"
JOBS = [
    {"id": n, "title": f"Lập trình viên {n}", "company": f"Công ty {n}", "logo": None, "location": "Hà Nội", "work_type": "Toàn thời gian", "level": "Junior", "salary": "15 - 25 triệu",
     "deadline": "2099-12-31", "status": "active", "created_at": "2026-12-01", "category_name": "Công nghệ thông tin", "description": "Mô tả", "related_jobs": []}
    for n in range(1, 41)
]


def skip(reason):
    print(f"glass-check: SKIPPED - {reason}")
    sys.exit(1 if os.environ.get("REQUIRE_BROWSER") == "1" else 0)


class Site(BaseHTTPRequestHandler):
    """dist/ with the SPA fallback, and a stub for the legacy ?action= API."""

    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith("/api/v1/"):
            body = rest_stub.reply(path, JOBS, [{"label": "Công nghệ thông tin", "icon": "code", "count": 40}])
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


def luminance(rgb):
    def channel(value):
        value /= 255
        return value / 12.92 if value <= 0.03928 else ((value + 0.055) / 1.055) ** 2.4

    r, g, b = (channel(v) for v in rgb[:3])
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    la, lb = sorted((luminance(a), luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def parse_color(text):
    """'rgb(26, 20, 16)' / 'rgba(...)' / 'color(srgb 0.1 0.1 0.1)' -> (r, g, b, alpha)."""
    text = text.strip()
    if text.startswith("color(srgb"):
        parts = [float(v) for v in text[text.index("srgb") + 4 : -1].replace("/", " ").split()]
        return tuple(round(v * 255) for v in parts[:3]) + ((parts[3] if len(parts) > 3 else 1.0),)
    numbers = [float(v) for v in text[text.index("(") + 1 : -1].replace("/", ",").replace(" ", ",").split(",") if v != ""]
    return (int(numbers[0]), int(numbers[1]), int(numbers[2]), numbers[3] if len(numbers) > 3 else 1.0)


GLASS_JS = """() => [...document.querySelectorAll('.glass')].filter(el => el.getBoundingClientRect().width > 0 && getComputedStyle(el).display !== 'none').map((el, index) => {
    el.setAttribute('data-glass-index', String(index));
    const style = getComputedStyle(el);
    const parts = [];
    for (const node of el.querySelectorAll('*')) {
        const own = [...node.childNodes].some(child => child.nodeType === 3 && child.textContent.trim());
        const isIcon = node.tagName.toLowerCase() === 'svg';
        if (own || isIcon) parts.push({ kind: isIcon ? 'icon' : 'text', label: (isIcon ? 'icon' : node.textContent.trim().slice(0, 24)), color: getComputedStyle(node).color });
    }
    return { index, tag: el.tagName.toLowerCase(), background: style.backgroundColor, filter: style.backdropFilter || style.webkitBackdropFilter || 'none', parts };
})"""


def open_context(browser, devices, route_css=None, reduced_transparency=False):
    context = browser.new_context(**devices["Pixel 5"], locale="vi-VN")
    context.add_init_script("localStorage.setItem('jobhot.consent', JSON.stringify({v: 1, diagnostics: false, at: '2026-01-01T00:00:00.000Z'}));")  # UI-14
    if route_css:
        def rewrite(route):
            response = route.fetch()
            route.fulfill(response=response, body=route_css(response.text()))
        context.route("**/assets/*.css", rewrite)
    page = context.new_page()
    if reduced_transparency:
        session = context.new_cdp_session(page)
        session.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-reduced-transparency", "value": "reduce"}]})
    return context, page


def measure_contrast(page, state, failures, report):
    from PIL import Image

    for path in ("/", "/jobs/1"):
        page.goto(f"http://127.0.0.1:{PORT}{path}", wait_until="networkidle")
        page.wait_for_timeout(300)
        glass = page.evaluate(GLASS_JS)
        if not glass:
            failures.append(f"{state} {path}: no visible .glass element found (the check would prove nothing)")
        for backdrop_name, backdrop in WORST_BACKDROPS.items():
            page.evaluate("(color) => { document.getElementById('worst')?.remove(); const d = document.createElement('div'); d.id = 'worst'; d.style.cssText = `position:fixed;inset:0;z-index:30;background:${color}`; document.body.appendChild(d); }", backdrop)
            page.wait_for_timeout(120)
            for item in glass:
                png = page.locator(f"[data-glass-index='{item['index']}']").screenshot()
                image = Image.open(io.BytesIO(png)).convert("RGB")
                width, height = image.size
                samples = [image.getpixel((int(width * fx), 3)) for fx in (0.3, 0.5, 0.7)]  # the top padding: no text there
                background = tuple(round(statistics.mean(s[i] for s in samples)) for i in range(3))
                worst = None
                for part in item["parts"]:
                    color = parse_color(part["color"])
                    minimum = ICON_MIN if part["kind"] == "icon" else TEXT_MIN
                    ratio = contrast(color, background)
                    if worst is None or ratio / minimum < worst[0] / worst[1]:
                        worst = (ratio, minimum, part["label"], part["kind"])
                    if ratio < minimum:
                        failures.append(f"{state} {path} <{item['tag']}> {part['kind']} '{part['label']}' over {backdrop_name}: {ratio:.2f}:1 < {minimum}:1 (glass pixels rgb{background})")
                if worst:
                    report.append((state, path, item["tag"], backdrop_name, worst[0], worst[2]))
        page.evaluate("document.getElementById('worst')?.remove()")


def main():
    if not (DIST / "index.html").exists():
        skip("no dist/ build (run `npm run build`)")
    try:
        from playwright.sync_api import sync_playwright
        import PIL  # noqa: F401
    except ImportError:
        skip("python packages `playwright` and `pillow` are required")

    server = ThreadingHTTPServer(("127.0.0.1", PORT), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    failures, report = [], []
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch()
            except Exception as error:
                skip(f"no Chromium for Playwright ({str(error).splitlines()[0][:100]})")
            devices = p.devices

            def states():
                yield "glass", {}
                yield "reduced-transparency", {"reduced_transparency": True}
                yield "no-backdrop-filter", {"route_css": lambda css: css.replace("@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px)))", f"@supports {UNSUPPORTED}")}

            for state, options in states():
                context, page = open_context(browser, devices, **options)
                page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
                if state == "reduced-transparency" and not page.evaluate("matchMedia('(prefers-reduced-transparency: reduce)').matches"):
                    failures.append("reduced-transparency: the browser did not apply the media feature (emulation failed), so the fallback was not tested")
                glass = page.evaluate(GLASS_JS)
                for item in glass:
                    background, filter_value = parse_color(item["background"]), item["filter"]
                    if state == "glass":
                        ok = "blur" in filter_value and 0.6 <= background[3] <= 0.9
                        expect = "blur filter and a translucent background (0.6-0.9)"
                    elif state == "reduced-transparency":
                        ok = filter_value == "none" and background[3] == 1.0
                        expect = "no filter and a fully opaque background"
                    else:
                        ok = filter_value == "none" and background[3] >= 0.9
                        expect = "no filter and a background that is at least 90% opaque"
                    print(f"  {'ok ' if ok else 'BAD'} {state}: <{item['tag']}> backdrop-filter={filter_value!r} background alpha={background[3]:.2f}")
                    if not ok:
                        failures.append(f"{state}: <{item['tag']}> expected {expect}, got filter={filter_value!r}, alpha={background[3]:.2f}")
                measure_contrast(page, state, failures, report)
                context.close()

            # Scroll cost, glass on and off (informational).
            timings = {}
            for label, extra in (("glass on", ""), ("glass off", ".glass{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}")):
                context, page = open_context(browser, devices)
                session = context.new_cdp_session(page)
                session.send("Emulation.setCPUThrottlingRate", {"rate": 4})
                page.goto(f"http://127.0.0.1:{PORT}/jobs", wait_until="networkidle")
                if extra:
                    page.add_style_tag(content=extra)
                page.wait_for_timeout(500)
                deltas = page.evaluate(
                    """() => new Promise(resolve => {
                        const total = document.documentElement.scrollHeight - innerHeight, frames = [];
                        let last = performance.now(), position = 0;
                        const tick = now => { frames.push(now - last); last = now; position += total / 150; scrollTo(0, position); position < total ? requestAnimationFrame(tick) : resolve(frames); };
                        requestAnimationFrame(tick);
                    })"""
                )
                deltas = deltas[2:]
                deltas.sort()
                timings[label] = (statistics.median(deltas), deltas[int(len(deltas) * 0.95) - 1], sum(d > 33.4 for d in deltas) / len(deltas) * 100, len(deltas))
                context.close()
            browser.close()
    finally:
        server.shutdown()

    checked = {(path, tag) for state, path, tag, _, _, _ in report if state == "glass"}
    for wanted in (("/", "header"), ("/", "nav"), ("/jobs/1", "div")):  # header, bottom navigation, sticky apply bar
        if wanted not in checked:
            failures.append(f"no glass <{wanted[1]}> was measured on {wanted[0]} (is the element gone, or hidden on a phone?)")
    print("\nGlass elements measured:", ", ".join(f"<{tag}> on {path}" for path, tag in sorted(checked)))
    print("\nWorst measured contrast per state (lowest first):")
    seen = set()
    for state, path, tag, backdrop, ratio, label in sorted(report, key=lambda r: r[4])[:9]:
        key = (state, tag, backdrop)
        if key not in seen:
            seen.add(key)
            print(f"  {ratio:5.2f}:1  {state:21s} <{tag}> on {backdrop:8s} ({path}, '{label}')")
    print("\nScroll, phone profile, CPU 4x slower, software rendering (RELATIVE cost only, not a phone):")
    for label, (median, p95, slow, count) in timings.items():
        print(f"  {label:10s} frame median {median:5.1f} ms, p95 {p95:5.1f} ms, {slow:4.1f}% of {count} frames over 33 ms")

    if failures:
        print("\nglass-check: FAILED")
        for failure in failures:
            print("  -", failure)
        sys.exit(1)
    print("\nglass-check: OK - fallbacks are solid, text and icons keep their contrast over the worst backgrounds.")


main()
