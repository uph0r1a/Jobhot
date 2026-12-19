# Glass scroll test on a real mid-range Android (DES-08)

`scripts/glass-check.py` proves the solid fallbacks and the text contrast, and prints a relative frame-time comparison, but headless Chromium has no GPU: it cannot tell you what `backdrop-filter: blur(20px)` costs on a phone. That has to be measured on one. About 15 minutes.

**Device:** an Android phone from the budget/mid range (roughly a 2-3 year old, 4 GB RAM class device: Snapdragon 6xx/7xx or Helio/Dimensity G-series), Chrome, battery saver off, plugged in or above 50 %. Use the real device, not an emulator.

**Build to test:** a preview deploy (or `npm run build && npx vite preview --host`) on the same Wi-Fi.

**Do, on each page** (`/jobs` with the list filled, `/jobs/<id>`, `/`):
1. Chrome on the phone -> `chrome://inspect` on the computer -> inspect the tab -> DevTools -> **Rendering** -> tick **Frame Rendering Stats**.
2. Scroll the page top to bottom and back, once slowly and once with a fast fling, with the glass header and the glass bottom navigation on screen.
3. Write down the FPS shown and whether the header/nav stutter or lag behind the finger.
4. Repeat with the glass forced solid: DevTools console, `document.head.append(Object.assign(document.createElement('style'), { textContent: '.glass{backdrop-filter:none!important}' }))`.
5. Check the dark band: scroll to the footer so the bottom navigation floats over the dark call-to-action, and read the small labels in the nav.

**Pass:** the glass run holds about 55 fps or better during a fling and is within about 10 fps of the solid run; the nav labels stay readable over the dark band.

**Fail:** a clearly lower frame rate than the solid run, or visible stutter. Then make the glass solid for the class of device (the `@supports` block of the `glass` utility in `docs/design/tokens.css` is the place; for example gate it behind `@media (min-width: 768px)`), and record the device and the numbers in `TODO.md` (DES-08).

Record the result (device model, Android and Chrome versions, fps with glass / solid) in the `DES-08` row of `TODO.md` and move it to `COMPLETE.md`.
