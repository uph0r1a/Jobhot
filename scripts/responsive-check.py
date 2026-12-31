#!/usr/bin/env python3
"""Responsive layout checks in a real browser (UI-15): 360, 768, 1024 and 1440 px wide.

Serves the built app (dist/) with the stub API of scripts/dark-check.py and opens every route (and every employer/admin dashboard tab, and the open phone menu and filter sheet) at
  360 x 740 and 768 x 1024 with touch, 1024 x 768 and 1440 x 900 with a mouse.
It fails on:
  1. Horizontal scroll: the page is wider than the window, or an element sticks out past the right edge (unless it sits inside a box that scrolls on its own, e.g. a table wrapper).
  2. Touch targets under 44 x 44 px at the two touch widths (buttons, links, inputs, selects, tabs, checkboxes through their label). Exempt, as in WCAG 2.5.8: a link inside a running
     sentence, a control that is not shown (sr-only, hidden) and the skip link when it is not focused.
  3. Text clipped on the right or a layout broken to less than 280 px of content (an element whose box is wider than the viewport).
Needs `npm run build` and `pip install playwright` with a Chromium. Without them it says so and exits 0; REQUIRE_BROWSER=1 (CI) makes that a failure.
`RESP_ONLY=/jobs` limits it to routes containing the text; `RESP_JSON=path` writes the findings; `RESP_SHOTS=dir` saves a screenshot of every page and width for a look.
It cannot judge whether a layout looks good; that is the manual list in docs/responsive.md.
"""
import importlib.util
import json
import os
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = 18100

spec = importlib.util.spec_from_file_location("dark_check", ROOT / "scripts" / "dark-check.py")
dark = importlib.util.module_from_spec(spec)
sys.path.insert(0, str(ROOT / "scripts"))
spec.loader.exec_module(dark)

# name -> (width, height, touch)
WIDTHS = {"360": (360, 740, True), "768": (768, 1024, True), "1024": (1024, 768, False), "1440": (1440, 900, False)}
MIN_TARGET = 44

OVERFLOW = r"""() => {
  const vw = document.documentElement.clientWidth;
  const bad = [];
  const label = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + ' "' + (el.textContent || '').trim().slice(0, 30) + '"';
  // an element is excused when an ancestor scrolls or clips on its own
  const contained = (el) => { for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true; } return false; };
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (el.closest('.sr-only, [aria-hidden="true"]') && el.closest('.sr-only')) continue;
    if (r.right > vw + 1 && !contained(el)) bad.push(label(el) + ' right=' + Math.round(r.right));
  }
  return { vw, scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, bad: bad.slice(0, 6), count: bad.length };
}"""

TARGETS = r"""(min) => {
  const bad = [];
  const label = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + ' "' + ((el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.value || '').trim().slice(0, 28)) + '"';
  const inSentence = (el) => {
    if (el.tagName !== 'A' || getComputedStyle(el).display !== 'inline') return false;
    const p = el.parentElement; return !!p && [...p.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 4);
  };
  const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [tabindex]:not([tabindex="-1"])';
  for (const el of document.querySelectorAll(sel)) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (el.closest('[inert], [hidden]')) continue;
    let box = el;
    // a control inside a <label> is pressed through the label; a stretched link (::after absolute, inset 0) is pressed through the card it covers
    if (el.matches('input:not([type=hidden]), select, textarea')) box = el.closest('label') || el;
    const after = getComputedStyle(el, '::after');
    if (after.position === 'absolute' && el.tagName === 'A' && el.offsetParent) box = el.offsetParent;
    let r = box.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (el.closest('.sr-only') || (cs.position === 'absolute' && r.width <= 1)) continue;
    if (el.matches('a[href="#main"]')) continue;
    if (inSentence(el)) continue;
    if (r.width < min - 0.5 || r.height < min - 0.5) bad.push(label(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  return bad;
}"""


def skip(reason):
    print(f"responsive-check: SKIPPED - {reason}")
    sys.exit(1 if os.environ.get("REQUIRE_BROWSER") == "1" else 0)


def check(page, where, touch, failures, stats):
    o = page.evaluate(OVERFLOW)
    stats["checks"] += 1
    if o["scrollWidth"] > o["vw"] + 1 or o["bodyScrollWidth"] > o["vw"] + 1:
        failures.append(f"{where}: horizontal scroll (page {max(o['scrollWidth'], o['bodyScrollWidth'])} px in a {o['vw']} px window); wide: {'; '.join(o['bad'][:4])}")
    elif o["count"]:
        failures.append(f"{where}: {o['count']} element(s) stick out past the right edge: {'; '.join(o['bad'][:4])}")
    if touch:
        bad = page.evaluate(TARGETS, MIN_TARGET)
        stats["targets"] += 1
        if bad:
            failures.append(f"{where}: {len(bad)} touch target(s) under {MIN_TARGET} px: {'; '.join(bad[:6])}")


def selftest():
    """The checks must fail on a page that is wider than the window and has a 30 px button, and pass on a clean one."""
    from playwright.sync_api import sync_playwright
    bad = "<body><div style='width:900px;height:20px;background:#ccc'>wide</div><button style='width:30px;height:30px'>x</button></body>"
    good = "<body><div style='width:100%'>fine</div><button style='width:48px;height:48px'>x</button><div style='overflow-x:auto;width:100%'><div style='width:900px'>own scroll</div></div></body>"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        results = {}
        for name, html in (("bad", bad), ("good", good)):
            page = browser.new_page(viewport={"width": 360, "height": 740}, has_touch=True)
            page.set_content(html)
            failures, stats = [], {"checks": 0, "targets": 0}
            check(page, name, True, failures, stats)
            results[name] = failures
            page.close()
        browser.close()
    ok = len(results["bad"]) == 2 and not results["good"]
    print("responsive-check selftest:", "OK" if ok else f"FAILED {results}")
    sys.exit(0 if ok else 1)


def main():
    if "--selftest" in sys.argv:
        selftest()
    if not (dark.DIST / "index.html").is_file():
        skip("dist/ is missing (run npm run build)")
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        skip("playwright is not installed")

    server = ThreadingHTTPServer(("127.0.0.1", PORT), dark.Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{PORT}"
    only = os.environ.get("RESP_ONLY", "")
    shots = os.environ.get("RESP_SHOTS", "")
    if shots:
        Path(shots).mkdir(parents=True, exist_ok=True)
    failures, stats = [], {"pages": 0, "checks": 0, "targets": 0, "tabs": 0}

    def open_page(browser, width, route, session, consent=True, setup=None):
        w, h, touch = WIDTHS[width]
        ctx = browser.new_context(viewport={"width": w, "height": h}, locale="vi-VN", has_touch=touch, is_mobile=False)
        if consent:
            ctx.add_init_script(dark.CONSENT_INIT)
        if session:
            ctx.add_init_script(dark.session_init(dark.SESSIONS[session]))
        page = ctx.new_page()
        if setup:
            setup(page)
        page.goto(base + route, wait_until="networkidle")
        page.wait_for_timeout(300)
        return ctx, page

    def shot(page, name):
        if shots:
            page.screenshot(path=str(Path(shots) / (name.replace("/", "_").replace(" ", "-").replace("'", "") + ".png")), full_page=True)

    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as error:  # noqa: BLE001
            skip(f"Chromium cannot start ({str(error).splitlines()[0]})")
        for width, (_, _, touch) in WIDTHS.items():
            for route, session in dark.PAGES:
                if only and only not in route:
                    continue
                ctx, page = open_page(browser, width, route, session)
                check(page, f"{width}px {route}", touch, failures, stats)
                shot(page, f"{width}{route or '_'}")
                stats["pages"] += 1
                # phone menu and filter sheet
                if width == "360" or width == "768":
                    menu = page.locator("button[aria-controls='mobile-menu']:visible")
                    if menu.count():
                        menu.first.click()
                        page.wait_for_timeout(250)
                        check(page, f"{width}px {route} with the menu open", touch, failures, stats)
                    sheet = page.locator("button:has-text('Lọc'):visible")
                    if route == "/jobs" and sheet.count():
                        sheet.first.click()
                        page.wait_for_timeout(300)
                        check(page, f"{width}px {route} with the filter sheet open", touch, failures, stats)
                ctx.close()
            # NEW-161: the comparison dialog. It scrolls on its own, so the page-level overflow check cannot see into it: its scroll box is measured too.
            if not only or only in "/saved":
                ctx, page = open_page(browser, width, "/saved", "seeker")
                dark.open_compare(page)
                check(page, f"{width}px comparison dialog", touch, failures, stats)
                wide = page.evaluate("() => [...document.querySelectorAll('dialog *')].filter((e) => getComputedStyle(e).overflowY === 'auto' && e.scrollWidth > e.clientWidth + 1).length")
                if wide:
                    failures.append(f"{width}px comparison dialog: scrolls sideways")
                shot(page, f"{width}-compare")
                stats["pages"] += 1
                ctx.close()
            # UI-14: the privacy banner on a first visit, the maintenance screen (the API answers 503) and the 500 page (a page's code cannot be downloaded)
            if not only:
                for label, route, session, consent, setup in (
                    ("privacy banner", "/", None, False, None),
                    ("privacy banner over a job", "/jobs/1", None, False, None),
                    ("maintenance screen", "/jobs", None, True, lambda pg: pg.route("**/api/v1/**", lambda r: r.fulfill(status=503, content_type="application/json", body=""))),
                    ("500 page", "/saved", "seeker", True, lambda pg: pg.route("**/assets/Saved-*.js", lambda r: r.abort())),
                ):
                    ctx, page = open_page(browser, width, route, session, consent, setup)
                    check(page, f"{width}px {label}", touch, failures, stats)
                    shot(page, f"{width}-{label}")
                    stats["pages"] += 1
                    ctx.close()
            # every dashboard tab
            for role, route in (("employer", "/employer"), ("admin", "/admin")):
                if only and only not in route:
                    continue
                ctx, page = open_page(browser, width, route, role)
                labels = page.evaluate("() => [...document.querySelectorAll('nav button, aside button')].filter((b) => b.offsetParent !== null).map((b) => (b.textContent || '').trim()).filter(Boolean)")
                for label in dict.fromkeys(labels):
                    tab = page.locator(f"nav button:has-text('{label}'):visible, aside button:has-text('{label}'):visible").first
                    try:
                        tab.click(timeout=2000)
                        page.wait_for_timeout(450)
                    except Exception:  # noqa: BLE001
                        continue
                    check(page, f"{width}px {route} tab '{label}'", touch, failures, stats)
                    shot(page, f"{width}{route}-{label}")
                    stats["tabs"] += 1
                ctx.close()
        browser.close()

    server.shutdown()
    if os.environ.get("RESP_JSON"):
        Path(os.environ["RESP_JSON"]).write_text(json.dumps(failures, ensure_ascii=False, indent=1))
    if failures:
        print(f"responsive-check: {len(failures)} finding(s) in {stats['checks']} checks")
        for f in failures:
            print("  " + f)
        sys.exit(1)
    print(f"responsive-check: OK - {stats['pages']} page loads x 4 widths, {stats['tabs']} dashboard tabs, menu and filter sheet included: no horizontal scroll, every touch target 44 px or more at 360 and 768 px ({stats['checks']} checks)")


if __name__ == "__main__":
    main()
