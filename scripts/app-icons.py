#!/usr/bin/env python3
"""FEAT-25: draws the app icons in public/ from the flame mark. Keep the path the same as Logo.tsx. Needs Playwright's Chromium and Pillow."""
import io
import pathlib

from PIL import Image
from playwright.sync_api import sync_playwright

PUBLIC = pathlib.Path(__file__).resolve().parent.parent / "public"
FLAME = "M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z"

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()

    def icon(size, scale):
        side = round(size * scale)
        page = browser.new_page(viewport={"width": size, "height": size})
        page.set_content(f'<body style="margin:0;height:{size}px;display:grid;place-items:center;background:#FFF8F0"><svg width="{side}" height="{side}" viewBox="4 0 16 20"><path fill="#FF5A1F" d="{FLAME}"/></svg>')
        image = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
        page.close()
        return image

    # The maskable flame stays inside the middle 80% that every launcher shape keeps.
    for name, size, scale in (("icon-192", 192, 0.8), ("icon-512", 512, 0.8), ("icon-maskable-512", 512, 0.62), ("apple-touch-icon", 180, 0.74)):
        icon(size, scale).save(PUBLIC / f"{name}.png", optimize=True)
    icon(64, 0.96).save(PUBLIC / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    browser.close()
