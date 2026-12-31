#!/usr/bin/env python3
"""Exports the reference frames in the dark theme (NEW-140): docs/design/screenshots/<frame>-dark.png.

The frames in docs/design/frames/ are static HTML with literal light colours, so there is nothing to switch. This script opens each one and replaces
every colour that equals a light token with that token's dark value, read from docs/design/tokens.css, then takes the picture. Text on the orange fill
keeps its ink, as in the app (`text-on-ember`); a dark ink area as wide as the page is a band (`--color-band`). Fonts come from node_modules, so no network.
Needs `npm ci` and `pip install playwright` with a Chromium.
"""
import base64
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CSS = re.sub(r"/\*.*?\*/", "", (ROOT / "docs/design/tokens.css").read_text(encoding="utf-8"), flags=re.S)


def tokens(start):
    body = CSS[CSS.index(start):]
    body = body[body.index("{") + 1:body.index("}")]
    return dict(re.findall(r"--color-([a-z-]+):\s*(#[0-9A-Fa-f]{6})", body))


LIGHT, DARK = tokens("@theme"), tokens(':root[data-theme="dark"]')


def rgb(value):
    return ",".join(str(int(value[i:i + 2], 16)) for i in (1, 3, 5))


def pairs(*names):
    return {rgb(LIGHT[n]): rgb(DARK[n]) for n in names}


BACKGROUND = pairs("cream", "surface", "sunken", "ember-soft", "warn-soft", "success-soft", "danger-soft", "info-soft", "ink", "line")
TEXT = pairs("ink", "muted", "ember-deep", "warn-ink", "success", "danger", "info", "cream")
TEXT["0,0,0"] = rgb(DARK["ink"])  # controls a frame leaves in the browser's default
BACKGROUND["239,239,239"] = rgb(DARK["surface"])
BORDER = pairs("line", "line-strong", "ink", "surface", "cream")
BORDER["138,122,109"] = rgb(DARK["line-strong"])  # the frames' older control border

APPLY = """([background, text, border, band, ember, onEmber]) => {
  const swap = (color, table) => color.replace(/rgba?\\((\\d+), (\\d+), (\\d+)(, [\\d.]+)?\\)/g, (all, r, g, b, a) => {
    const to = table[`${r},${g},${b}`];
    return to ? `rgba(${to}${a || ', 1'})` : all;
  });
  const all = [document.documentElement, ...document.querySelectorAll('body, body *')];
  const before = new Map(all.map((el) => [el, getComputedStyle(el)]).map(([el, s]) => [el, {
    bg: s.backgroundColor, color: s.color, fill: s.fill, stroke: s.stroke, width: el.getBoundingClientRect().width,
    sides: ['Top', 'Right', 'Bottom', 'Left'].map((side) => s[`border${side}Color`]),
  }]));
  const onOrange = (el) => {
    for (let node = el; node && before.has(node); node = node.parentElement) {
      const bg = before.get(node).bg;
      if (bg !== 'rgba(0, 0, 0, 0)') return bg === `rgb(${ember.replaceAll(',', ', ')})`;
    }
    return false;
  };
  for (const [el, was] of before) {
    const isBand = was.width >= innerWidth * 0.9 && was.bg === `rgb(${onEmber.replaceAll(',', ', ')})`;
    el.style.backgroundColor = isBand ? `rgb(${band})` : swap(was.bg, background);
    ['Top', 'Right', 'Bottom', 'Left'].forEach((side, i) => { el.style[`border${side}Color`] = swap(was.sides[i], border); });
    const orange = onOrange(el);
    el.style.color = orange ? was.color : swap(was.color, text);
    if (el instanceof SVGElement && !orange) { el.style.fill = swap(was.fill, text); el.style.stroke = swap(was.stroke, text); }
  }
  if (!document.body.style.backgroundColor || getComputedStyle(document.body).backgroundColor === 'rgba(0, 0, 0, 0)') document.body.style.backgroundColor = background['255,248,240'];
  document.documentElement.style.backgroundColor = `rgb(${background['255,248,240']})`;
  document.documentElement.style.colorScheme = 'dark';
}"""


def fonts():
    faces = []
    for family, folder, pattern, weight in [("Be Vietnam Pro", "@fontsource/be-vietnam-pro", "be-vietnam-pro-{s}-{w}-normal.woff2", w) for w in (400, 500, 600, 700)] + [
        ("Fraunces", "@fontsource-variable/fraunces", "fraunces-{s}-opsz-normal.woff2", None)
    ]:
        for subset, ranges in (("latin", "U+0000-00FF, U+2000-206F"), ("latin-ext", "U+0100-02BA"), ("vietnamese", "U+0102-0103, U+0110-0111, U+1EA0-1EF9, U+01A0-01B0")):
            data = (ROOT / "node_modules" / folder / "files" / pattern.format(s=subset, w=weight)).read_bytes()
            faces.append(f"@font-face{{font-family:'{family}';font-weight:{weight or '100 900'};unicode-range:{ranges};src:url(data:font/woff2;base64,{base64.b64encode(data).decode()})}}")
    return "".join(faces)


def main():
    out = ROOT / "docs/design/screenshots"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for frame in sorted((ROOT / "docs/design/frames").glob("*.html")):
            page = browser.new_page(viewport={"width": 390 if "mobile" in frame.name else 1280, "height": 900})
            page.route(re.compile(r"^https?://"), lambda route: route.abort())
            page.goto(frame.as_uri())
            page.add_style_tag(content=fonts())
            page.evaluate("document.fonts.ready")
            page.evaluate(APPLY, [BACKGROUND, TEXT, BORDER, rgb(DARK["band"]), rgb(LIGHT["ember"]), rgb(LIGHT["ink"])])
            target = out / f"{frame.stem}-dark.png"
            page.screenshot(path=str(target), full_page=True)
            print(target.relative_to(ROOT))
            page.close()
        browser.close()


if __name__ == "__main__":
    main()
