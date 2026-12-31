#!/usr/bin/env python3
"""Visual regression tests for the component library (UI-18).

Builds nothing itself: it photographs the component gallery (`npm run build:gallery` -> dist-gallery/, source src/gallery/Gallery.tsx) in headless Chromium and
compares every photo with the committed baseline in tests/visual/baselines/.

  python3 scripts/visual-check.py              compare; exit 1 on a difference, a missing baseline or a baseline nobody produces any more
  python3 scripts/visual-check.py --update     rewrite the baselines (every photo is taken twice and must come out the same, or nothing is written)
  python3 scripts/visual-check.py --selftest   the comparison itself, on synthetic images (needs only Pillow): it must see a moved border and ignore a 1-level colour change
  python3 scripts/visual-check.py button chip  only the cases whose name contains one of these words

What is photographed: each `<section data-case>` of the gallery, in the light and the dark theme (`<html data-theme>`), at desktop (1024 px) and phone (390 px) width; the
sections marked `data-focus` once more with the keyboard focus ring on; and each modal (`?modal=<id>`) as a whole viewport, so the scrim and the shadow are in the picture.
Made repeatable on purpose: the browser clock is fixed (FROZEN_NOW), the time zone and locale are fixed, CSS animations are finished and held by Playwright, fonts are the
self-hosted files of the build (fontsource), and the page waits for `document.fonts.ready`.

A difference is a pixel whose colour moves by more than PIXEL_TOLERANCE in any channel; the photo fails when more than MAX_DIFF_RATIO of its pixels differ. A failing photo
leaves test-results/visual/<name>.actual.png and <name>.diff.png (baseline | actual | difference) to look at.

Baselines are tied to the browser that took them: another Chromium build can anti-alias text differently, and then every photo with text fails at once. When that happens
and the pages look right, regenerate with --update on that browser and review the pictures (git diff shows them) before committing. CI pins the Playwright version in the workflow
for this reason (docs/visual-regression.md).
Needs `pip install playwright pillow` with a Chromium. Without them it says so and exits 0; REQUIRE_BROWSER=1 (CI) makes that a failure.
"""
import io
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist-gallery"
BASELINES = ROOT / "tests" / "visual" / "baselines"
RESULTS = ROOT / "test-results" / "visual"
PORT = 18097
# The component gallery lives at /components: src/gallery/main.tsx shows the Ember design review (DES-07) at "/" and with ?des07, so a photo taken at "/" has no [data-case].
GALLERY_PATH = "/components"

FROZEN_NOW = "2026-12-17T08:00:00+07:00"
THEMES = ("light", "dark")
VIEWPORTS = {"desktop": {"width": 1024, "height": 800}, "phone": {"width": 390, "height": 844}}
MODALS = ("dialog-center", "dialog-sheet", "dialog-drawer", "confirm-dialog")
PIXEL_TOLERANCE = 6  # per channel, 0-255
MAX_DIFF_RATIO = 0.0005  # 0.05 % of the pixels


def skip(reason):
    print(f"visual-check: SKIPPED - {reason}")
    sys.exit(1 if os.environ.get("REQUIRE_BROWSER") == "1" else 0)


# ---- the comparison (Pillow only) -------------------------------------------------------------------------------------------------------

def compare(baseline_bytes, actual_bytes):
    """-> (ok, message, diff_image or None). Sizes must match; then pixels beyond the tolerance are counted."""
    from PIL import Image, ImageChops

    a = Image.open(io.BytesIO(baseline_bytes)).convert("RGB")
    b = Image.open(io.BytesIO(actual_bytes)).convert("RGB")
    if a.size != b.size:
        return False, f"size changed {a.size[0]}x{a.size[1]} -> {b.size[0]}x{b.size[1]}", None
    diff = ImageChops.difference(a, b)
    # a pixel differs when ANY channel moves by more than the tolerance
    channels = [c.point(lambda v: 255 if v > PIXEL_TOLERANCE else 0) for c in diff.split()]
    mask = ImageChops.lighter(ImageChops.lighter(channels[0], channels[1]), channels[2])
    count = mask.histogram()[255]
    total = a.size[0] * a.size[1]
    if count / total > MAX_DIFF_RATIO:
        return False, f"{count} of {total} pixels differ ({100 * count / total:.2f} %, the limit is {100 * MAX_DIFF_RATIO:.2f} %)", mask
    return True, "", None


def side_by_side(baseline_bytes, actual_bytes, mask):
    from PIL import Image

    a = Image.open(io.BytesIO(baseline_bytes)).convert("RGB")
    b = Image.open(io.BytesIO(actual_bytes)).convert("RGB")
    m = (mask or Image.new("L", a.size, 0)).convert("RGB")
    w = max(a.size[0], b.size[0])
    h = max(a.size[1], b.size[1])
    sheet = Image.new("RGB", (w * 3 + 20, h), (255, 0, 255))
    for i, im in enumerate((a, b, m)):
        sheet.paste(im, (i * (w + 10), 0))
    out = io.BytesIO()
    sheet.save(out, "PNG")
    return out.getvalue()


def png(image):
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def selftest():
    from PIL import Image, ImageDraw

    base = Image.new("RGB", (300, 120), (255, 248, 240))
    ImageDraw.Draw(base).rectangle([20, 20, 280, 100], outline=(26, 20, 16), width=2)
    failures = []

    same, _, _ = compare(png(base), png(base))
    if not same:
        failures.append("an image differs from itself")

    moved = base.copy()
    ImageDraw.Draw(moved).rectangle([20, 20, 280, 100], outline=(255, 248, 240), width=2)
    ImageDraw.Draw(moved).rectangle([20, 24, 280, 104], outline=(26, 20, 16), width=2)
    seen, message, _ = compare(png(base), png(moved))
    if seen:
        failures.append("a border moved by 4 pixels was not seen")

    nudged = base.point(lambda v: max(0, v - 1))
    ok, _, _ = compare(png(base), png(nudged))
    if not ok:
        failures.append("a colour change of 1 level (anti-aliasing noise) was reported")

    colour = base.copy()
    ImageDraw.Draw(colour).rectangle([20, 20, 280, 100], fill=(194, 65, 12))
    seen, _, _ = compare(png(base), png(colour))
    if seen:
        failures.append("a filled area in another colour was not seen")

    taller = Image.new("RGB", (300, 130), (255, 248, 240))
    seen, message, _ = compare(png(base), png(taller))
    if seen or "size changed" not in message:
        failures.append("a changed size was not reported")

    if failures:
        print("visual-check selftest FAILED:\n  " + "\n  ".join(failures))
        sys.exit(1)
    print("visual-check selftest: ok (identical, moved border, filled area and size are seen; 1-level noise is not)")
    sys.exit(0)


# ---- the photographs ---------------------------------------------------------------------------------------------------------------------

class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        target = (DIST / path.lstrip("/")).resolve()
        if path != "/" and target.is_file() and DIST in target.parents:
            kind = {".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".html": "text/html"}.get(target.suffix, "application/octet-stream")
            body = target.read_bytes()
        else:
            kind, body = "text/html", (DIST / "gallery.html").read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def settle(page, theme):
    page.evaluate("(t) => document.documentElement.setAttribute('data-theme', t)", theme)
    page.evaluate("() => document.fonts.ready")
    page.evaluate("() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))")


def photos(page, theme, viewport, only):
    """Yield (name, png bytes) for one theme and viewport. Each name is <case>.<theme>.<viewport>."""
    suffix = f"{theme}.{viewport}"
    page.goto(f"http://127.0.0.1:{PORT}{GALLERY_PATH}")
    page.wait_for_selector("[data-case]")
    settle(page, theme)
    cases = page.evaluate("() => [...document.querySelectorAll('[data-case]')].map(e => [e.dataset.case, e.hasAttribute('data-focus')])")
    for case, focus in cases:
        if only and not any(word in case for word in only):
            continue
        section = page.locator(f'[data-case="{case}"]')
        section.scroll_into_view_if_needed()
        yield f"{case}.{suffix}", section.screenshot(animations="disabled", caret="hide")
        if focus:
            page.keyboard.press("Shift")  # a keyboard interaction first, so :focus-visible (the ring) applies to the programmatic focus
            target = section.locator("[data-focus-target], input, a[href='#main']").first
            target.focus()
            yield f"{case}--focus.{suffix}", section.screenshot(animations="disabled", caret="hide")
            page.evaluate("() => document.activeElement && document.activeElement.blur()")
    for modal in MODALS:
        if only and not any(word in modal for word in only):
            continue
        # A fresh page for every modal: the browser remembers whether the last interaction was the keyboard (the focus photos above), and the dialog's first
        # focused control (the close button) would show or hide its ring depending on it.
        fresh = page.context.new_page()
        fresh.clock.set_fixed_time(FROZEN_NOW)
        fresh.goto(f"http://127.0.0.1:{PORT}{GALLERY_PATH}?modal={modal}")
        fresh.wait_for_selector("dialog[open]")
        settle(fresh, theme)
        shot = fresh.screenshot(animations="disabled", caret="hide")
        fresh.close()
        yield f"{modal}.{suffix}", shot


def take_all(browser_type, only, twice):
    results = {}
    unstable = []
    for viewport, size in VIEWPORTS.items():
        context = browser_type.new_context(viewport=size, device_scale_factor=1, locale="vi-VN", timezone_id="Asia/Ho_Chi_Minh", color_scheme="light", reduced_motion="reduce")
        page = context.new_page()
        page.clock.set_fixed_time(FROZEN_NOW)
        for theme in THEMES:
            for name, data in photos(page, theme, viewport, only):
                results[name] = data
        if twice:
            for theme in THEMES:
                for name, data in photos(page, theme, viewport, only):
                    ok, why, _ = compare(results[name], data)
                    if not ok:
                        unstable.append(f"{name}: {why}")
        context.close()
    return results, unstable


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    flags = {a for a in sys.argv[1:] if a.startswith("--")}
    try:
        import PIL  # noqa: F401
    except ImportError:
        skip("Pillow is not installed (pip install pillow)")
    if "--selftest" in flags:
        selftest()
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        skip("Playwright is not installed (pip install playwright && playwright install chromium)")
    if not (DIST / "gallery.html").is_file():
        skip("dist-gallery/ is missing: run `npm run build:gallery` first")

    server = ThreadingHTTPServer(("127.0.0.1", PORT), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    update = "--update" in flags
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch()
            except Exception as error:  # noqa: BLE001
                skip(f"no Chromium to launch ({str(error).splitlines()[0]})")
            try:
                results, unstable = take_all(browser, args, twice=update)
            finally:
                browser.close()
    finally:
        server.shutdown()

    if update:
        if unstable:
            print("visual-check: NOT updated - these photos are not repeatable (a second take differs):")
            for line in unstable:
                print("  " + line)
            sys.exit(1)
        BASELINES.mkdir(parents=True, exist_ok=True)
        changed = 0
        for name, data in sorted(results.items()):
            path = BASELINES / f"{name}.png"
            if not path.exists() or path.read_bytes() != data:
                path.write_bytes(data)
                changed += 1
        stale = [] if args else sorted(f for f in BASELINES.glob("*.png") if f.stem not in results)
        for path in stale:
            path.unlink()
        print(f"visual-check: {len(results)} baselines ({changed} written, {len(stale)} stale removed) in tests/visual/baselines. Look at them before you commit.")
        return

    failures = []
    RESULTS.mkdir(parents=True, exist_ok=True)
    for old in RESULTS.glob("*.png"):
        old.unlink()
    for name, data in sorted(results.items()):
        path = BASELINES / f"{name}.png"
        if not path.is_file():
            failures.append(f"{name}: no baseline (run --update, look at the picture, commit it)")
            (RESULTS / f"{name}.actual.png").write_bytes(data)
            continue
        ok, why, mask = compare(path.read_bytes(), data)
        if not ok:
            failures.append(f"{name}: {why}")
            (RESULTS / f"{name}.actual.png").write_bytes(data)
            (RESULTS / f"{name}.diff.png").write_bytes(side_by_side(path.read_bytes(), data, mask))
    if not args:
        for path in sorted(BASELINES.glob("*.png")):
            if path.stem not in results:
                failures.append(f"{path.stem}: a baseline that no gallery case produces any more (rename or remove it with --update)")
    if failures:
        print(f"visual-check: {len(failures)} of {len(results)} photos FAILED")
        for line in failures:
            print("  " + line)
        print("Pictures of the failures: test-results/visual/ (<name>.diff.png = baseline | actual | difference).")
        sys.exit(1)
    print(f"visual-check: all {len(results)} photos match their baselines ({len(THEMES)} themes x {len(VIEWPORTS)} widths, focus rings, {len(MODALS)} modals)")


if __name__ == "__main__":
    main()
