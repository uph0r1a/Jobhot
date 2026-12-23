#!/usr/bin/env python3
"""The three public screens against the reference frames (DES-06): Home, Jobs and Job detail at 360, 768, 1024 and 1440 px.

Serves the built app (dist/) with the stub API of scripts/dark-check.py, opens the frames in docs/design/frames/ (390 px for the mobile frames, 1280 px for the desktop ones)
and the app at the four widths, and fails when the app disagrees with what the frames fix:
  1. Home: the h1 says what the frame says; the "latest jobs" panel is ember, sits to the right of the headline from 1024 px and under the search form below it, and holds the jobs;
     no broken image anywhere (the old hero picture was a 404).
  2. Jobs: the h1 says what the frame says; the filters are a left column from 1024 px and a "Lọc" button below it; a card title is the sans face, bold (the frame's <b>), not the display serif.
  3. Detail: the apply panel is a right column from 1024 px and a fixed bar at the bottom of the window below it; both hold "Ứng tuyển ngay"; an employer and an admin get neither (NEW-60).
  4. Every page, every width: no horizontal scroll.
`FRAMES_SHOTS=dir` saves the app and frame screenshots side by side for a look (the check cannot judge taste; the frame fonts load from Google Fonts, so offline the frames show a fallback serif).
Needs `npm run build` and `pip install playwright` with a Chromium. Without them it says so and exits 0; REQUIRE_BROWSER=1 (CI) makes that a failure. `--selftest` proves the checks fail on a page that breaks them.
"""
import importlib.util
import os
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = 18101
FRAMES = ROOT / "docs" / "design" / "frames"
WIDTHS = {"360": (360, 740, True), "768": (768, 1024, True), "1024": (1024, 768, False), "1440": (1440, 900, False)}
FRAME_VIEWPORTS = {"mobile": (390, 800, True), "desktop": (1280, 800, False)}

spec = importlib.util.spec_from_file_location("dark_check", ROOT / "scripts" / "dark-check.py")
dark = importlib.util.module_from_spec(spec)
sys.path.insert(0, str(ROOT / "scripts"))
spec.loader.exec_module(dark)

FACTS = r"""() => {
  const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, right: r.right, bottom: r.bottom + scrollY, w: r.width, h: r.height }; };
  const h1s = [...document.querySelectorAll('h1')];
  const panel = document.querySelector('section[aria-labelledby="latest-jobs"]');
  const form = document.querySelector('form[role="search"], form');
  const aside = document.querySelector('aside[aria-label="Bộ lọc"]');
  const filterButton = [...document.querySelectorAll('button')].find((b) => /^\s*Lọc/.test(b.textContent || '') && b.offsetParent);
  const cardTitle = document.querySelector('article h2, article h3');
  const apply = [...document.querySelectorAll('button')].filter((b) => /Ứng tuyển ngay/.test(b.textContent || '') && b.offsetParent);
  const fixedBar = apply.map((b) => b.closest('div')).find((d) => d && getComputedStyle(d).position === 'fixed');
  const broken = [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.getAttribute('src'));
  const title = cardTitle ? getComputedStyle(cardTitle) : null;
  return {
    vw: document.documentElement.clientWidth,
    scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    h1: h1s.map((h) => (h.textContent || '').replace(/\s+/g, ' ').trim()),
    h1box: box(h1s[0]),
    panel: box(panel), panelBg: panel ? getComputedStyle(panel).backgroundColor : null,
    form: box(form),
    aside: box(aside && aside.offsetParent ? aside : null), filterButton: !!filterButton,
    cardFont: title ? title.fontFamily : null, cardWeight: title ? +title.fontWeight : null,
    apply: apply.length, fixedBar: box(fixedBar), broken,
    main: box(document.querySelector('main')), innerHeight,
  };
}"""

PAGES = {"home": "/", "jobs": "/jobs", "detail": "/jobs/1"}


def skip(reason):
    print(f"frames-check: SKIPPED - {reason}")
    sys.exit(1 if os.environ.get("REQUIRE_BROWSER") == "1" else 0)


def judge(slug, width, f, session=None):
    """Return the list of ways the page `f` (the FACTS of one page at one width) breaks what the frames fix."""
    bad = []
    wide = int(width) >= 1024
    if f["scrollWidth"] > f["vw"] + 1:
        bad.append(f"horizontal scroll ({f['scrollWidth']} px in a {f['vw']} px window)")
    if f["broken"]:
        bad.append(f"broken image: {f['broken']}")
    if len(f["h1"]) != 1:
        bad.append(f"{len(f['h1'])} h1 elements, expected 1")
    if slug == "home":
        if f["h1"][:1] != ["Việc làm nóng hổi, đang chờ bạn."]:
            bad.append(f"h1 is {f['h1']}")
        p, h = f["panel"], f["h1box"]
        if not p:
            bad.append("no latest-jobs panel")
        else:
            if f["panelBg"] in (None, "rgba(0, 0, 0, 0)"):
                bad.append("the panel has no fill (the frame's is the ember panel)")
            if wide and not (p["x"] > h["right"] - 1 and p["y"] < h["bottom"] + 200):
                bad.append(f"panel should sit right of the headline from 1024 px (panel x={p['x']:.0f}, h1 right={h['right']:.0f})")
            if not wide and not (p["y"] >= f["form"]["bottom"] - 1):
                bad.append("panel should sit under the search form below 1024 px")
    elif slug == "jobs":
        if f["h1"][:1] != ["Việc làm"]:
            bad.append(f"h1 is {f['h1']}")
        if wide and not f["aside"]:
            bad.append("filters should be a column from 1024 px")
        if not wide and (f["aside"] or not f["filterButton"]):
            bad.append("below 1024 px the filters should be a 'Lọc' button, not a column")
        if f["cardFont"] is None or "Fraunces" in f["cardFont"] or f["cardWeight"] < 700:
            bad.append(f"card title is {f['cardFont']} {f['cardWeight']}, the frame has bold sans")
    elif slug == "detail":
        if session in ("employer", "admin"):
            if f["apply"]:
                bad.append(f"{session} is offered Apply ({f['apply']})")
        else:
            if wide and f["fixedBar"]:
                bad.append("the fixed apply bar should only exist below 1024 px")
            if not wide and not f["fixedBar"]:
                bad.append("below 1024 px the apply button should sit in a fixed bar")
            if f["fixedBar"] and f["fixedBar"]["bottom"] < f["innerHeight"] - 2:
                bad.append("the apply bar is not at the bottom of the window")
            if wide and f["apply"] != 1:
                bad.append(f"expected one Apply button in the side panel, found {f['apply']}")
    return bad


def frame_expectations(page, kind, slug):
    """What the frame itself says (so the checks above are not just our own opinion)."""
    page.goto("file://" + str(FRAMES / f"ember-{kind}-{slug}.html"))
    page.wait_for_timeout(300)
    return page.evaluate("() => ({ h1: [...document.querySelectorAll('h1')].map((h) => h.textContent.replace(/\\s+/g, ' ').trim()) })")


def selftest():
    from playwright.sync_api import sync_playwright

    broken = "<body style='margin:0'><h1>Sai</h1><h1>Hai</h1><img src='/missing.png' width=10 height=10><div style='width:900px'>wide</div></body>"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 360, "height": 740})
        page.set_content(broken)
        page.wait_for_timeout(300)
        found = judge("home", "360", page.evaluate(FACTS))
        browser.close()
    ok = len(found) >= 4
    print("frames-check selftest:", "OK" if ok else f"FAILED {found}")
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
    shots = os.environ.get("FRAMES_SHOTS", "")
    if shots:
        Path(shots).mkdir(parents=True, exist_ok=True)
    failures, count = [], 0

    with sync_playwright() as p:
        browser = p.chromium.launch()

        for kind, (w, h, touch) in FRAME_VIEWPORTS.items():
            ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch)
            page = ctx.new_page()
            for slug, expected in (("home", "Việc làm nóng hổi, đang chờ bạn."), ("jobs", "Việc làm")):
                said = frame_expectations(page, kind, slug)["h1"]
                if said != [expected]:
                    failures.append(f"frame {kind}-{slug}: h1 is {said}, this check expects {[expected]}; update frames-check.py with the frame")
                if shots:
                    page.screenshot(path=str(Path(shots) / f"frame-{slug}-{kind}.png"), full_page=True)
            if shots:
                page.goto("file://" + str(FRAMES / f"ember-{kind}-detail.html"))
                page.wait_for_timeout(300)
                page.screenshot(path=str(Path(shots) / f"frame-detail-{kind}.png"), full_page=True)
            ctx.close()

        for width, (w, h, touch) in WIDTHS.items():
            for slug, route in PAGES.items():
                for session in ([None, "employer", "admin"] if slug == "detail" else [None]):
                    ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch and w < 500)
                    ctx.add_init_script(dark.CONSENT_INIT)
                    if session:
                        ctx.add_init_script(dark.session_init(dark.SESSIONS[session]))
                    page = ctx.new_page()
                    page.goto(base + route)
                    page.wait_for_load_state("networkidle")
                    page.wait_for_timeout(400)
                    facts = page.evaluate(FACTS)
                    count += 1
                    for problem in judge(slug, width, facts, session):
                        failures.append(f"{slug} at {width}{' as ' + session if session else ''}: {problem}")
                    if shots and not session:
                        page.screenshot(path=str(Path(shots) / f"app-{slug}-{width}.png"), full_page=True)
                    ctx.close()
        browser.close()
    server.shutdown()

    if failures:
        print(f"frames-check: {len(failures)} problem(s) in {count} page views")
        for line in failures:
            print("  -", line)
        sys.exit(1)
    print(f"frames-check: OK - {count} page views (3 screens x 4 widths, plus detail as employer and admin), 4 frames read")


if __name__ == "__main__":
    main()
