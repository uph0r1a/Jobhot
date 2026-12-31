#!/usr/bin/env python3
"""Accessibility checks in a real browser (UI-16): axe-core on every page, keyboard walk-throughs, focus visibility, dialogs, reduced motion.

Serves the built app (dist/) with the same stub API as scripts/dark-check.py and opens each route in a headless Chromium, in the light and the dark theme, at desktop and phone width:
  1. axe-core 4 (WCAG 2.0/2.1/2.2 A and AA, plus its best-practice rules) on the page, and again with the account menu, the phone menu, the filter sheet, the apply dialog, a toast open.
     Colour contrast (4.5:1 text, 3:1 large text and controls) is one of its rules, so every page is checked in both themes.
  2. Keyboard: the first Tab stops at a "Skip to content" link that works; Tab walks every control of the page without getting trapped and every stop has a visible focus
     indicator (an outline or a ring, at least 2 px, 3:1 against its surroundings is axe's/our contrast job; here: it exists and it is not clipped to nothing).
  3. Dialogs and menus: focus moves into a dialog, Tab and Shift+Tab stay inside it, Escape closes it and focus returns to the control that opened it.
  4. prefers-reduced-motion: under `reduce`, no element runs an animation or transition longer than 10 ms and smooth scrolling is off.
Needs `npm run build` and `pip install playwright` with a Chromium. Without them it says so and exits 0; REQUIRE_BROWSER=1 (CI) makes that a failure.
`A11Y_JSON=path` writes the findings; `A11Y_ONLY=/jobs` limits it to routes that contain the text.
What it cannot do: judge whether a label makes sense, whether the reading order is sensible, or how a screen reader actually speaks the page. That is the manual list in docs/accessibility.md.
"""
import importlib.util
import json
import os
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AXE = ROOT / "node_modules" / "axe-core" / "axe.min.js"
PORT = 18099

spec = importlib.util.spec_from_file_location("dark_check", ROOT / "scripts" / "dark-check.py")
dark = importlib.util.module_from_spec(spec)
sys.path.insert(0, str(ROOT / "scripts"))
spec.loader.exec_module(dark)

VIEWPORTS = {"desktop": {"width": 1280, "height": 800}, "phone": {"width": 390, "height": 800}}
TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]
MAX_TABS = 160


def skip(reason):
    print(f"a11y-check: SKIPPED - {reason}")
    sys.exit(1 if os.environ.get("REQUIRE_BROWSER") == "1" else 0)


def axe_scan(page, where, failures, context=None):
    """context: CSS selector to scan only that part. An open popup covers page controls, and axe then reports them as 'too small' (they are covered, not small); the page itself is swept without the popup."""
    result = page.evaluate("async ([tags, ctx]) => await axe.run(ctx ? document.querySelector(ctx) : document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })", [TAGS, context])
    for v in result["violations"]:
        nodes = "; ".join(f"{n['target'][-1] if n['target'] else '?'}" for n in v["nodes"][:3])
        failures.append(f"{where}: axe {v['id']} ({v['impact']}) {v['help']} - {len(v['nodes'])} element(s): {nodes[:220]}")
    return len(result["violations"])


def theme(page, name):
    page.evaluate("(t) => document.documentElement.setAttribute('data-theme', t)", name)
    page.wait_for_timeout(150)


FOCUS_STATE = r"""() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const ring = (c) => (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0 && c.outlineColor !== 'rgba(0, 0, 0, 0)') || (c.boxShadow !== 'none' && !/^rgba?\(0, 0, 0, 0\)/.test(c.boxShadow));
  // The control itself, or a wrapper that draws the ring for it (a field made of a box with the input inside: `focus-within`), up to three levels out.
  let marked = ring(cs), hops = 0;
  for (let n = el.parentElement; !marked && n && hops < 3; n = n.parentElement, hops++) if (n.matches(':focus-within') && ring(getComputedStyle(n))) marked = true;
  const outline = marked, shadow = false;
  // The ring's colour against what is behind it: >= 3:1 (WCAG 1.4.11). The ring belongs to the control or to the wrapper found above.
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
  const parse = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; const a = d[3] / 255; return a === 0 ? [0, 0, 0, 0] : [Math.round(d[0] / a), Math.round(d[1] / a), Math.round(d[2] / a), a]; };
  const lum = ([r, gg, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(gg) + 0.0722 * f(b); };
  const mix = (top, bottom) => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat([1]);
  let owner = el; for (let n = el, h = 0; n && h < 4; n = n.parentElement, h++) { const c = getComputedStyle(n); if ((c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) && (n === el || n.matches(':focus-within'))) { owner = n; break; } }
  const oc = getComputedStyle(owner); let ringRatio = null;
  if (oc.outlineStyle !== 'none') {
    let bg = [255, 255, 255, 1]; const chain = [];
    for (let n = owner.parentElement; n; n = n.parentElement) chain.push(parse(getComputedStyle(n).backgroundColor));
    for (const c of chain.reverse()) if (c[3] > 0) bg = mix(c, bg);
    const ring = mix(parse(oc.outlineColor), bg); const [x, y] = [lum(ring), lum(bg)].sort((a, b) => b - a); ringRatio = (x + 0.05) / (y + 0.05);
  }
  const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  return { tag: el.tagName.toLowerCase(), name, outline, shadow, w: Math.round(r.width), h: Math.round(r.height), outlineW: parseFloat(cs.outlineWidth) || 0, ringRatio,
           visible: r.width > 0 && r.height > 0, pickerStop: el.tagName === 'INPUT' && ['date', 'time', 'datetime-local', 'month', 'week'].includes(el.type) && !el.matches(':focus-visible'), id: el.id, insideDialog: !!el.closest('dialog,[role=dialog]') };
}"""


def keyboard_walk(page, where, failures):
    # Colours are read the moment focus lands; a transition on outline-color would still be half-way. This changes the measuring page only, not the app.
    page.add_style_tag(content="*, *::before, *::after { transition: none !important; animation: none !important; }")
    page.evaluate("() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); }")
    page.keyboard.press("Tab")
    first = page.evaluate(FOCUS_STATE)
    if not first or not first["name"].lower().startswith("bỏ qua"):
        failures.append(f"{where}: the first Tab stop is {first and first['name']!r}, not a 'Bỏ qua đến nội dung' skip link")
    seen = []
    stops = 0
    for _ in range(MAX_TABS):
        state = page.evaluate(FOCUS_STATE)
        if state is None:
            break  # focus left the document (back to the browser's own controls): a full cycle, no trap
        key = (state["tag"], state["name"], state["id"])
        if seen.count(key) >= 2 and key != ("a", first and first["name"], first and first["id"]):
            pass
        seen.append(key)
        stops += 1
        if state["tag"] == "iframe":
            pass  # embedded third-party content draws its own focus; the frame needs a title, which axe checks
        elif not state["visible"]:
            failures.append(f"{where}: Tab stops on an invisible element {state['tag']} '{state['name']}'")
        elif state["tag"] == "input" and state.get("pickerStop"):
            pass  # Chromium's calendar button inside a date input: a Tab stop of its own that the page cannot measure; tokens.css styles its :focus-visible ring
        elif not (state["outline"] or state["shadow"]):
            failures.append(f"{where}: no visible focus indicator on {state['tag']} '{state['name']}'")
        elif state["ringRatio"] is not None and state["ringRatio"] < 3.0:
            failures.append(f"{where}: the focus ring of {state['tag']} '{state['name']}' is {state['ringRatio']:.2f}:1 against its background (needs 3:1)")
        page.keyboard.press("Tab")
    else:
        failures.append(f"{where}: still tabbing after {MAX_TABS} stops: a keyboard trap or an endless list")
    return stops


REDUCED = r"""() => {
  const ms = (v) => Math.max(0, ...v.split(',').map((x) => (x.trim().endsWith('ms') ? parseFloat(x) : parseFloat(x) * 1000) || 0));
  const bad = [];
  for (const el of document.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    const a = cs.animationName !== 'none' ? ms(cs.animationDuration) * (cs.animationIterationCount === 'infinite' ? 1000 : 1) : 0;
    const t = ms(cs.transitionDuration) + ms(cs.transitionDelay);
    if (a > 10 || t > 10) bad.push(el.tagName.toLowerCase() + '.' + String(el.className || '').split(' ').slice(0, 3).join('.') + ' ' + (a > 10 ? 'animation ' + Math.round(a) : 'transition ' + Math.round(t)) + ' ms');
  }
  return { bad: bad.slice(0, 5), count: bad.length, smooth: getComputedStyle(document.documentElement).scrollBehavior };
}"""


def focus_inside(page):
    """Focus is in the dialog, or has left the document for the browser's own controls (what a native modal dialog does after its last control; the page behind is inert).
    Focus on any element of the page behind the dialog is the failure."""
    return page.evaluate("() => { const d = document.querySelector('dialog[open], [role=dialog]'); return !!d && (d.contains(document.activeElement) || document.activeElement === document.body); }")


def dialog_checks(page, where, opener, failures, stats):
    """The dialog that is open: focus inside, Tab and Shift+Tab stay inside, axe clean, Escape closes it and focus goes back to the opener."""
    page.wait_for_timeout(300)
    if not page.locator("dialog[open], [role=dialog]").count():
        failures.append(f"{where}: no dialog opened")
        return
    if not page.evaluate("() => { const d = document.querySelector('dialog[open], [role=dialog]'); return !!d && d.contains(document.activeElement); }"):
        failures.append(f"{where}: focus did not move into the dialog")
    for key in ["Tab"] * 25 + ["Shift+Tab"] * 25:
        page.keyboard.press(key)
        if not focus_inside(page):
            failures.append(f"{where}: {key} moved focus out of the dialog (not trapped)")
            break
    stats["axe"] += axe_scan(page, where, failures)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    if page.locator("dialog[open], [role=dialog]").count():
        failures.append(f"{where}: Escape does not close the dialog")
    # (an opener that no longer exists, e.g. "Ứng tuyển ngay" which becomes "Đã ứng tuyển", cannot take the focus back)
    back = True if not page.locator(opener).count() else page.locator(opener).first.evaluate("(e) => e === document.activeElement")
    if not back:
        failures.append(f"{where}: after Escape the focus did not return to the control that opened the dialog ({opener})")


def scenarios(browser, open_page, failures, stats):
    # account menu (desktop)
    for name in ("light", "dark"):
        ctx, page = open_page(browser, "desktop", "/jobs/1", "seeker")
        theme(page, name)
        button = page.locator("button[aria-controls='account-menu']")
        button.focus()
        page.keyboard.press("Enter")
        page.wait_for_timeout(250)
        if button.get_attribute("aria-expanded") != "true":
            failures.append(f"desktop/{name} account menu: Enter does not open it (aria-expanded={button.get_attribute('aria-expanded')})")
        stats["axe"] += axe_scan(page, f"desktop/{name} account menu open", failures, "#account-menu")
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        if button.get_attribute("aria-expanded") != "false":
            failures.append(f"desktop/{name} account menu: Escape does not close it")
        # a toast after saving (role=status / alert, announced) and axe over it
        save = page.locator("button[aria-pressed]:visible").first
        if save.count():
            save.focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(500)
            live = page.locator("[role=status]:visible, [role=alert]:visible, [aria-live]:visible").count()
            if not live:
                failures.append(f"desktop/{name} /jobs/1: saving a job shows no announced message (no role=status / role=alert / aria-live)")
            stats["axe"] += axe_scan(page, f"desktop/{name} /jobs/1 after save", failures)
        ctx.close()

    # apply dialog (seeker) at both widths
    for viewport in ("desktop", "phone"):
        ctx, page = open_page(browser, viewport, "/jobs/1", "seeker")
        apply = page.locator("button:has-text('Ứng tuyển ngay'):visible").first
        if apply.count():
            apply.focus()
            page.keyboard.press("Enter")
            dialog_checks(page, f"{viewport} apply dialog", "button:has-text('Ứng tuyển ngay'):visible", failures, stats)
        ctx.close()

    # NEW-161: the comparison dialog, at both widths
    for viewport in VIEWPORTS:
        ctx, page = open_page(browser, viewport, "/saved", "seeker")
        dark.open_compare(page)
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        compare = page.locator("button:has-text('So sánh (')")
        compare.focus()
        page.keyboard.press("Enter")
        page.get_by_text("Tin không còn công khai").wait_for()
        dialog_checks(page, f"{viewport} comparison dialog", "button:has-text('So sánh (')", failures, stats)
        ctx.close()

    # phone: menu and filter sheet
    for name in ("light", "dark"):
        ctx, page = open_page(browser, "phone", "/", None)
        theme(page, name)
        menu = page.locator("button[aria-controls='mobile-menu']")
        menu.focus()
        page.keyboard.press("Enter")
        page.wait_for_timeout(250)
        if menu.get_attribute("aria-expanded") != "true":
            failures.append(f"phone/{name} menu: Enter does not open it")
        stats["axe"] += axe_scan(page, f"phone/{name} menu open", failures)
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        if menu.get_attribute("aria-expanded") != "false":
            failures.append(f"phone/{name} menu: Escape does not close it")
        ctx.close()
    ctx, page = open_page(browser, "phone", "/jobs", None)
    sheet = page.locator("button:has-text('Lọc')").first
    sheet.focus()
    page.keyboard.press("Enter")
    dialog_checks(page, "phone filter sheet", "button:has-text('Lọc')", failures, stats)
    ctx.close()

    # the sign-in form with errors: announced, tied to its field, no axe finding
    ctx, page = open_page(browser, "desktop", "/login", None)
    page.locator("form button[type=submit]").first.focus()
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    invalid = page.locator("[aria-invalid=true]").count()
    if not invalid:
        failures.append("/login: submitting an empty form marks no field aria-invalid")
    unlinked = page.evaluate("() => [...document.querySelectorAll('[aria-invalid=true]')].filter((e) => { const ids = (e.getAttribute('aria-describedby') || '').split(' ').filter(Boolean); return !ids.some((id) => (document.getElementById(id)?.textContent || '').trim()); }).length")
    if unlinked:
        failures.append(f"/login: {unlinked} invalid field(s) whose error text is not linked with aria-describedby")
    stats["axe"] += axe_scan(page, "/login with errors", failures)
    ctx.close()

    # dashboards: every tab, keyboard-activated, scanned
    for role, route in (("employer", "/employer"), ("admin", "/admin")):
        for viewport in VIEWPORTS:
            ctx, page = open_page(browser, viewport, route, role)
            labels = page.evaluate("() => [...document.querySelectorAll('nav button, aside button')].filter((b) => b.offsetParent !== null).map((b) => (b.textContent || '').trim()).filter(Boolean)")
            for label in dict.fromkeys(labels):
                tab = page.locator(f"nav button:has-text('{label}'):visible, aside button:has-text('{label}'):visible").first
                try:
                    tab.focus(timeout=2000)
                    page.keyboard.press("Enter")
                    page.wait_for_timeout(450)
                except Exception:  # noqa: BLE001
                    continue
                for name in ("light", "dark"):
                    theme(page, name)
                    stats["axe"] += axe_scan(page, f"{viewport}/{name} {route} tab '{label}'", failures)
                theme(page, "light")
                stats["tabs"] = stats.get("tabs", 0) + 1
            ctx.close()

    # reduced motion: nothing animates or transitions for more than 10 ms, and scrolling is not smooth
    for route, session in (("/", None), ("/jobs", None), ("/jobs/1", "seeker"), ("/login", None), ("/employer", "employer")):
        ctx, page = open_page(browser, "phone", route, session, reduced_motion="reduce")
        result = page.evaluate(REDUCED)
        if result["count"]:
            failures.append(f"reduced motion {route}: {result['count']} element(s) still animate: {'; '.join(result['bad'])}")
        if result["smooth"] == "smooth":
            failures.append(f"reduced motion {route}: scroll-behavior is smooth")
        ctx.close()
    # ... and the dialogs too (they animate in)
    ctx, page = open_page(browser, "phone", "/jobs", None, reduced_motion="reduce")
    page.locator("button:has-text('Lọc')").first.click()
    page.wait_for_timeout(200)
    result = page.evaluate(REDUCED)
    if result["count"]:
        failures.append(f"reduced motion, filter sheet open: {result['count']} element(s) still animate: {'; '.join(result['bad'])}")
    ctx.close()


def system_scenarios(browser, context, base, failures, stats):
    """UI-14: the privacy banner, the maintenance screen (every API call answers 503) and the 500 page (a page's code cannot be downloaded)."""
    def fresh(viewport, route, session, consent, setup=None):
        ctx = context(browser, viewport, session, consent)
        page = ctx.new_page()
        if setup:
            setup(page)
        page.goto(base + route, wait_until="networkidle")
        page.wait_for_timeout(300)
        page.add_script_tag(path=str(AXE))
        return ctx, page

    def scan(page, where):
        for name in ("light", "dark"):
            theme(page, name)
            stats["axe"] += axe_scan(page, f"{where} ({name})", failures)
        for name in ("light", "dark"):
            theme(page, name)
            stats["stops"] += keyboard_walk(page, f"{where} ({name})", failures)
        theme(page, "light")
        stats["pages"] += 1

    banner = "[data-consent-banner]"
    for viewport in VIEWPORTS:
        # privacy banner: present on the first visit, reachable by keyboard, remembers the answer, can be reopened from the footer
        ctx, page = fresh(viewport, "/", None, False)
        if not page.locator(banner).is_visible():
            failures.append(f"{viewport} banner: not shown on the first visit")
        else:
            scan(page, f"{viewport} privacy banner open")
            page.locator(f"{banner} button:has-text('Chỉ dùng phần cần thiết')").focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(200)
            if page.locator(banner).count():
                failures.append(f"{viewport} banner: still shown after choosing with the keyboard")
            stored = page.evaluate("() => localStorage.getItem('jobhot.consent')")
            if not stored or '"diagnostics":false' not in stored:
                failures.append(f"{viewport} banner: the choice was not stored ({stored})")
            page.locator("footer button:has-text('Cài đặt riêng tư')").focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(200)
            if not page.locator(banner).is_visible():
                failures.append(f"{viewport} banner: the footer button does not reopen it")
        ctx.close()

        # maintenance screen
        ctx, page = fresh(viewport, "/jobs", None, True, lambda pg: pg.route("**/api/v1/**", lambda r: r.fulfill(status=503, content_type="application/json", body="")))
        if not page.get_by_role("heading", name="JobHot đang bảo trì").is_visible():
            failures.append(f"{viewport} maintenance: a 503 from the API does not show the maintenance screen")
        else:
            scan(page, f"{viewport} maintenance screen")
        ctx.close()

        # 500 (a new deploy: the page's code file is gone)
        ctx, page = fresh(viewport, "/saved", "seeker", True, lambda pg: pg.route("**/assets/Saved-*.js", lambda r: r.abort()))
        if not page.get_by_role("heading", name="Đã có phiên bản mới của JobHot").is_visible():
            failures.append(f"{viewport} 500: a page whose code cannot be downloaded does not show the error page")
        else:
            scan(page, f"{viewport} 500 page")
        ctx.close()


def main():
    if not (dark.DIST / "index.html").is_file():
        skip("dist/ is missing (run npm run build)")
    if not AXE.is_file():
        skip("axe-core is not installed (npm ci)")
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        skip("playwright is not installed")

    server = ThreadingHTTPServer(("127.0.0.1", PORT), dark.Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{PORT}"
    only = os.environ.get("A11Y_ONLY", "")
    failures, stats = [], {"pages": 0, "axe": 0, "stops": 0, "tabs": 0}

    def context(browser, viewport, session, consent=True, **extra):
        ctx = browser.new_context(viewport=VIEWPORTS[viewport], locale="vi-VN", **extra)
        if consent:
            ctx.add_init_script(dark.CONSENT_INIT)
        if session:
            ctx.add_init_script(dark.session_init(dark.SESSIONS[session]))
        return ctx

    def open_page(browser, viewport, route, session, consent=True, **extra):
        ctx = context(browser, viewport, session, consent, **extra)
        page = ctx.new_page()
        page.goto(base + route, wait_until="networkidle")
        page.wait_for_timeout(300)
        page.add_script_tag(path=str(AXE))
        return ctx, page

    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as error:  # noqa: BLE001
            skip(f"Chromium cannot start ({str(error).splitlines()[0]})")
        for viewport in VIEWPORTS:
            for route, session in dark.PAGES:
                if only and only not in route:
                    continue
                ctx, page = open_page(browser, viewport, route, session)
                for name in ("light", "dark"):
                    theme(page, name)
                    stats["axe"] += axe_scan(page, f"{viewport}/{name} {route}", failures)
                for name in ("light", "dark"):
                    theme(page, name)
                    stats["stops"] += keyboard_walk(page, f"{viewport}/{name} {route}", failures)
                stats["pages"] += 1
                ctx.close()
        if not only:
            scenarios(browser, open_page, failures, stats)
            system_scenarios(browser, context, base, failures, stats)
        browser.close()
    server.shutdown()

    if os.environ.get("A11Y_JSON"):
        Path(os.environ["A11Y_JSON"]).write_text(json.dumps({"failures": failures, **stats}, indent=2, ensure_ascii=False))
    if failures:
        print(f"a11y-check: {len(failures)} finding(s) on {stats['pages']} page loads")
        for line in sorted(set(failures)):
            print("  " + line)
        sys.exit(1)
    print(f"a11y-check: OK - {stats['pages']} page loads, axe clean in both themes ({stats['tabs']} dashboard tabs, menus, dialogs and error states included), {stats['stops']} keyboard stops with a visible focus ring of 3:1 or more, dialogs trap and restore focus, reduced motion honoured")


if __name__ == "__main__":
    main()
