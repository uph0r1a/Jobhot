#!/usr/bin/env python3
"""FEAT-23: draws public/og-image.png (1200x630), the card shown when a JobHot link is shared.

Run it again after the logo or headline font changes (DES-01): python3 scripts/og-image.py
Needs `npm ci` (for the self-hosted fonts) and Playwright's Chromium. Keep the flame path the same as Logo.tsx.
"""
import pathlib
import tempfile

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONTS = ROOT / "node_modules"


def face(family, path):
    return f"@font-face{{font-family:{family};src:url('{(FONTS / path).as_uri()}');font-weight:100 900}}"


# Vietnamese first, Latin second: each file holds only its own glyphs.
CSS = "".join(
    face("Display", f"@fontsource-variable/fraunces/files/fraunces-{part}-wght-normal.woff2")
    + face("Body", f"@fontsource/be-vietnam-pro/files/be-vietnam-pro-{part}-600-normal.woff2")
    for part in ("vietnamese", "latin")
)

PAGE = f"""<!doctype html><meta charset="utf-8"><style>{CSS}
html,body{{margin:0;width:1200px;height:630px;background:#FFF8F0;color:#1A1410}}
body{{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px}}
.logo{{display:flex;align-items:center;gap:20px;font:700 144px/1.2 Display;letter-spacing:-.02em}}
svg{{width:150px;height:150px}}
p{{margin:0;font:600 48px/1.4 Body}}
.bar{{position:fixed;left:0;right:0;bottom:0;height:24px;background:#FF5A1F}}
</style>
<div class="logo"><svg viewBox="0 0 24 24"><path fill="#FF5A1F" d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z"/></svg>JobHot</div>
<p>Tìm việc làm nhanh</p><div class="bar"></div>"""

with tempfile.TemporaryDirectory() as folder, sync_playwright() as playwright:
    source = pathlib.Path(folder, "og.html")
    source.write_text(PAGE, encoding="utf-8")
    browser = playwright.chromium.launch()
    page = browser.new_page(viewport={"width": 1200, "height": 630})
    page.goto(source.as_uri())
    page.evaluate("document.fonts.ready")
    if page.evaluate("[...document.fonts].filter(f => f.status === 'error').length"):
        raise SystemExit("og-image: a font failed to load (run npm ci first)")
    page.screenshot(path=str(ROOT / "public" / "og-image.png"))
    browser.close()
print("og-image: wrote public/og-image.png")
