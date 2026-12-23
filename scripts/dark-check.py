#!/usr/bin/env python3
"""Dark theme check in a real browser (UI-02, docs/design/tokens.css).

Opens the built app (dist/) in headless Chromium against a stub API and renders every main route, on a desktop and a phone viewport,
in the two ways the dark theme can be switched on: the attribute (`<html data-theme="dark">`) and the system setting
(`prefers-color-scheme: dark`, no attribute). On the rendered colours of every visible element it proves:
  1. readable text: each text element reaches 4.5:1 against its real background (3:1 for large text: >= 24 px, or >= 18.66 px bold);
  2. no light-only surface: no visible block with real area has a light background (relative luminance > 0.45) unless it is one of the
     colours that must not flip (the ember fill, the on-solid fills) and carries dark text;
  3. the page itself is dark (html/body background), `color-scheme` is dark, and both switches give the same page background and ink;
  4. the same holds for the floating pieces: account menu, filter sheet (dialog) and toast;
  5. the escape hatches work: `data-theme="light"` under a dark system setting renders the light page.
Screenshots go to $DARK_SHOTS if set. Needs `npm run build` and `pip install playwright pillow` with a Chromium. Without them it says so and exits 0;
REQUIRE_BROWSER=1 (CI) makes that a failure.
"""
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import rest_stub

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
PORT = 18097
TEXT_MIN, LARGE_MIN = 4.5, 3.0
JOB = {"id": 1, "title": "Lập trình viên Frontend", "company": "Công ty Ánh Dương", "logo": None, "location": "Hà Nội", "work_type": "Toàn thời gian", "level": "Junior",
       "salary": "15 - 25 triệu", "deadline": "2099-12-31", "status": "active", "created_at": "2026-12-01", "category_name": "Công nghệ thông tin",
       "description": "Xây dựng giao diện web.\nYêu cầu: React, TypeScript.", "related_jobs": [], "applicants": 3}
JOBS = [dict(JOB, id=n, title=f"Lập trình viên {n}") for n in range(1, 9)]
CATEGORIES = [{"label": "Công nghệ thông tin", "icon": "code", "count": 8}, {"label": "Kinh doanh", "icon": "briefcase", "count": 4}]
SAVED = [dict(rest_stub.job_dto(j), jobId=j["id"]) for j in JOBS[:3]]
EXTRA = {
    "/me/saved-jobs": {"items": SAVED, "page": 1, "pageSize": 100, "total": len(SAVED)},
    "/me/applications": {"page": 1, "pageSize": 20, "total": 2, "items": [{"id": j["id"], "jobId": j["id"], "status": "new", "appliedAt": "2026-12-01", "title": j["title"], "company": j["company"], "location": j["location"]} for j in JOBS[:2]]},
    "/me/profile": {"fullName": "Nguyễn Văn An", "email": "an@example.com", "phone": "0901234567", "avatar": None},
    "/employer/company": {"company": "Công ty Ánh Dương", "industry": "Công nghệ", "email": "hr@example.com", "website": "https://example.com", "bio": "Mô tả"},
}
SESSIONS = {
    "seeker": {"role": "user", "name": "Nguyễn Văn An", "email": "an@example.com", "rememberMe": "true"},
    "employer": {"role": "employer", "name": "Công ty Ánh Dương", "email": "hr@example.com", "company": "Công ty Ánh Dương", "rememberMe": "true"},
    "admin": {"role": "admin", "name": "Quản trị", "email": "admin@example.com", "rememberMe": "true"},
}
def session_init(user):
    """SEC-10: the sign-in token is an HttpOnly cookie the page cannot read, so a seeded session is the `signedIn` hint in localStorage plus a GET /me answer
    (the app asks /me on start and fills its in-memory session from it). Returns the init script for `context.add_init_script`."""
    me = {"id": 1, "name": user.get("name"), "email": user.get("email"), "role": user["role"], "industry": None, "company": user.get("company"), "avatar": None}
    remember = "localStorage.setItem('rememberMe', 'true');" if user.get("rememberMe") == "true" else ""
    return (
        "localStorage.setItem('signedIn', '1');" + remember
        + "const __me = " + json.dumps(me) + ";"
        + "const __fetch = window.fetch.bind(window);"
        + "window.fetch = (input, init) => String(input instanceof Request ? input.url : input).split('?')[0].endsWith('/api/v1/me')"
        + " ? Promise.resolve(new Response(JSON.stringify(__me), {status: 200, headers: {'Content-Type': 'application/json'}})) : __fetch(input, init);"
    )


# UI-14: the privacy banner floats over the page until the visitor has answered. Checks that photograph or measure the page start from "already answered" (necessary only);
# the banner has its own scenarios in a11y-check.py and responsive-check.py.
CONSENT_INIT = "localStorage.setItem('jobhot.consent', JSON.stringify({v: 1, diagnostics: false, at: '2026-01-01T00:00:00.000Z'}));"
PAGES = [  # (route, session)
    ("/", None), ("/jobs", None), ("/jobs/1", None), ("/companies", None), ("/contact", None), ("/about", None), ("/privacy", None), ("/terms", None),
    ("/login", None), ("/register", None), ("/forgot-password", None),
    ("/khong-co-trang-nay", None), ("/admin", "seeker"),  # 404 and 403 (UI-14)
    ("/saved", "seeker"), ("/applications", "seeker"), ("/account", "seeker"), ("/employer", "employer"), ("/admin", "admin"),
]
VIEWPORTS = {"desktop": {"width": 1280, "height": 800}, "phone": {"width": 390, "height": 800}}

MEASURE = r"""() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const parse = (c) => {  // any CSS colour (rgb, oklab, color-mix, ...) -> [r, g, b, alpha] by letting the browser rasterise it
    g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data; const a = d[3] / 255;
    return a === 0 ? [0, 0, 0, 0] : [Math.round(d[0] / a), Math.round(d[1] / a), Math.round(d[2] / a), a];
  };
  const lum = ([r,g,b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126*f(r) + 0.7152*f(g) + 0.0722*f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const over = (top, bottom) => { const a = top[3]; return [0,1,2].map(i => top[i]*a + bottom[i]*(1-a)).concat([1]); };
  const root = parse(getComputedStyle(document.documentElement).backgroundColor);
  const page = root[3] > 0 ? root : parse(getComputedStyle(document.body).backgroundColor);
  const base = page[3] > 0 ? over(page, [255,255,255,1]) : [255,255,255,1];
  const effectiveBg = (el) => {
    const chain = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const c = parse(cs.backgroundColor);
      if (cs.backgroundImage !== 'none') chain.push({ image: true });
      if (c[3] > 0) chain.push({ c });
      if (c[3] === 1) break;
    }
    let bg = base, image = false;
    for (let i = chain.length - 1; i >= 0; i--) { if (chain[i].image) image = true; else bg = over(chain[i].c, bg); }
    return { bg, image };
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0; };
  const text = [], lightBlocks = [];
  const label = (el) => (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''));
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ');
    const { bg, image } = effectiveBg(el);
    if (own && !image) {
      const fg = parse(cs.color); const fgc = over(fg, bg);
      const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700;
      const large = size >= 24 || (size >= 18.66 && bold);
      text.push({ el: label(el), text: own.slice(0, 30), ratio: ratio(fgc, bg), large, fg: fgc.map(Math.round), bg: bg.map(Math.round) });
    }
    const own_bg = parse(cs.backgroundColor); const r = el.getBoundingClientRect();
    if (own_bg[3] >= 0.9 && r.width * r.height > 1500 && lum(own_bg) > 0.45 && lum(parse(cs.color)) > 0.2 && !['IMG','VIDEO','CANVAS','svg','path'].includes(el.tagName)) {
      lightBlocks.push({ el: label(el), bg: own_bg.slice(0,3).map(Math.round), area: Math.round(r.width * r.height), text: (el.textContent || '').trim().slice(0, 24) });
    }
  }
  const cs = getComputedStyle(document.documentElement);
  return { text, lightBlocks, page: base.map(Math.round), ink: getComputedStyle(document.body).color, scheme: cs.colorScheme,
           overflow: document.documentElement.scrollWidth > innerWidth + 1 };
}"""


def skip(reason):
    print(f"dark-check: SKIPPED - {reason}")
    sys.exit(1 if os.environ.get("REQUIRE_BROWSER") == "1" else 0)


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith("/api/v1/"):
            body = rest_stub.reply(path, JOBS, CATEGORIES, EXTRA)
            return self._send(200 if body is not None else 204, "application/json", b"" if body is None else json.dumps(body).encode())
        target = (DIST / path.lstrip("/")).resolve()
        if path != "/" and target.is_file() and DIST in target.parents:
            kind = {".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".json": "application/json"}.get(target.suffix, "application/octet-stream")
            return self._send(200, kind, target.read_bytes())
        self._send(200, "text/html", (DIST / "index.html").read_bytes())

    do_POST = do_GET

    def _send(self, status, kind, body):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def force(page, mode, theme="dark"):
    if mode == "attribute":
        page.evaluate("(t) => document.documentElement.setAttribute('data-theme', t)", theme)
        page.wait_for_timeout(150)


def judge(result, where, failures, stats):
    stats["text"] += len(result["text"])
    for item in result["text"]:
        need = LARGE_MIN if item["large"] else TEXT_MIN
        if item["ratio"] < need:
            failures.append(f"{where}: text '{item['text']}' ({item['el']}) {item['ratio']:.2f}:1 < {need}:1  fg {item['fg']} on bg {item['bg']}")
    for block in result["lightBlocks"]:
        failures.append(f"{where}: light surface {block['el']} rgb{tuple(block['bg'])} ({block['area']} px²) '{block['text']}'")
    if "dark" not in result["scheme"]:
        failures.append(f"{where}: color-scheme is '{result['scheme']}', not dark")
    luminance = sum(result["page"]) / 3
    if luminance > 60:
        failures.append(f"{where}: the page background rgb{tuple(result['page'])} is not dark")
    if result["overflow"]:
        failures.append(f"{where}: horizontal overflow")


def main():
    if not (DIST / "index.html").is_file():
        skip("dist/ is missing (run npm run build)")
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        skip("playwright is not installed")

    server = ThreadingHTTPServer(("127.0.0.1", PORT), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{PORT}"
    shots = Path(os.environ["DARK_SHOTS"]) if os.environ.get("DARK_SHOTS") else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
    failures, stats, pages_seen = [], {"text": 0}, set()
    signature = {}  # (route, viewport) -> {mode: (page bg, ink)}

    def context_for(browser, mode, viewport, session):
        # "attribute": the system setting stays LIGHT, so only <html data-theme="dark"> can make the page dark
        ctx = browser.new_context(viewport=VIEWPORTS[viewport], color_scheme="light" if mode == "attribute" else "dark", locale="vi-VN")
        init = CONSENT_INIT
        if session:
            init += session_init(SESSIONS[session])
        if init:
            ctx.add_init_script(init)
        return ctx

    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as error:
            skip(f"Chromium cannot start ({str(error).splitlines()[0]})")
        for viewport in VIEWPORTS:
            for mode in ("attribute", "system"):
                for route, session in PAGES:
                    ctx = context_for(browser, mode, viewport, session)
                    page = ctx.new_page()
                    page.goto(base + route, wait_until="networkidle")
                    page.wait_for_timeout(350)
                    force(page, mode)
                    where = f"{viewport}/{mode} {route}"
                    result = page.evaluate(MEASURE)
                    judge(result, where, failures, stats)
                    signature.setdefault((route, viewport), {})[mode] = (tuple(result["page"]), result["ink"])
                    pages_seen.add(route)
                    if shots and mode == "attribute":
                        page.screenshot(path=str(shots / f"{viewport}-{route.strip('/').replace('/', '-') or 'home'}.png"), full_page=True)

                    if route == "/" and session is None and viewport == "desktop":
                        pass
                    ctx.close()

                # floating pieces
                ctx = context_for(browser, mode, viewport, "seeker")
                page = ctx.new_page()
                page.goto(base + "/jobs/1", wait_until="networkidle")
                page.wait_for_timeout(300)
                force(page, mode)
                if viewport == "desktop":
                    page.locator("button[aria-controls='account-menu']").click()
                    page.wait_for_timeout(300)
                    judge(page.evaluate(MEASURE), f"{viewport}/{mode} account menu", failures, stats)
                    page.keyboard.press("Escape")
                    saves = page.locator("button[aria-pressed]")
                    (saves.first if saves.count() else page.get_by_role("button", name="Lưu").first).click()
                    page.wait_for_timeout(400)
                    judge(page.evaluate(MEASURE), f"{viewport}/{mode} toast", failures, stats)
                ctx.close()
                ctx = context_for(browser, mode, viewport, None)
                page = ctx.new_page()
                page.goto(base + "/jobs", wait_until="networkidle")
                force(page, mode)
                if viewport == "phone":
                    page.locator("button:has-text('Lọc')").first.click()
                    page.wait_for_timeout(400)
                    judge(page.evaluate(MEASURE), f"{viewport}/{mode} filter sheet", failures, stats)
                    if shots and mode == "attribute":
                        page.screenshot(path=str(shots / "phone-filter-sheet.png"))
                ctx.close()

        # both switches must give the same page
        for key, modes in signature.items():
            if len(modes) == 2 and modes["attribute"] != modes["system"]:
                failures.append(f"{key[1]} {key[0]}: attribute and system dark differ: {modes['attribute']} vs {modes['system']}")

        # escape hatch: forced light under a dark system setting
        ctx = browser.new_context(viewport=VIEWPORTS["desktop"], color_scheme="dark", locale="vi-VN")
        ctx.add_init_script(CONSENT_INIT)
        page = ctx.new_page()
        page.goto(base + "/", wait_until="networkidle")
        force(page, "attribute", "light")
        light = page.evaluate(MEASURE)
        if sum(light["page"]) / 3 < 200 or "dark" in light["scheme"]:
            failures.append(f"data-theme=light under a dark system setting did not give a light page: {light['page']} {light['scheme']}")
        ctx.close()

        # per-scheme theme-color
        ctx = browser.new_context(viewport=VIEWPORTS["desktop"], color_scheme="dark")
        ctx.add_init_script(CONSENT_INIT)
        page = ctx.new_page()
        page.goto(base + "/", wait_until="networkidle")
        metas = page.evaluate("() => [...document.querySelectorAll('meta[name=theme-color]')].map(m => [m.media, m.content])")
        if not any("dark" in (media or "") for media, _ in metas):
            failures.append(f"no <meta name=theme-color> for the dark scheme: {metas}")
        ctx.close()
        browser.close()
    server.shutdown()

    if failures:
        print("dark-check: FAILED")
        seen = set()
        for f in failures:
            if f not in seen:
                seen.add(f)
                print(" - " + f)
        print(f"\n{len(seen)} problem(s); {stats['text']} text elements measured")
        sys.exit(1)
    print(f"dark-check: OK - {len(pages_seen)} routes x 2 viewports x 2 switches, {stats['text']} text elements measured, menu / toast / filter sheet included")


if __name__ == "__main__":
    main()
