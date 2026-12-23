# Responsive layout (UI-15)

Widths: **360** (small phone), **768** (tablet portrait), **1024** (tablet landscape / small laptop), **1440** (desktop). Rules: no horizontal scroll, touch targets 44 x 44 px or more.

## Automated: `make responsive` (`scripts/responsive-check.py`, CI job `responsive`)

Serves the built app with the stub API and opens, in Chromium, 360 x 740 and 768 x 1024 with touch, 1024 x 768 and 1440 x 900 with a mouse:

- every public, auth and account route, and every employer and admin dashboard tab (48 tab views), plus the phone menu and the `/jobs` filter sheet open;
- **fails** if the page is wider than the window or any element sticks out past the right edge (a box that scrolls on its own, such as a table wrapper, is excused);
- **fails** at 360 and 768 if a button, link, input, select, tab, checkbox or icon button is under 44 x 44 px. Counted as WCAG 2.5.8 does: an input inside a `<label>` counts as the label, a card link stretched with `after:absolute after:inset-0` counts as the card, a link inside a running sentence is exempt, `sr-only` and hidden things are skipped.

`python3 scripts/responsive-check.py --selftest` proves the checks fail on a wide page and a 30 px button. `RESP_SHOTS=dir` saves a full-page picture of every page and width; `RESP_ONLY=/jobs`, `RESP_JSON=file`.

### Found and fixed while writing it (about 25 kinds of control)

Logo link 32 px, footer links 28, "Phổ biến" pills 25, filter pills and dashboard filter inputs/selects 40, show-password button 40, header Đăng nhập/Đăng ký 40, "Xem tất cả", "Quay lại kết quả", "Quên mật khẩu?", "Quay lại đăng nhập", Contact e-mail and phone links, message and candidate e-mail links. They are now `min-h-11` / `h-11` (`lg:min-h-0` / `lg:h-10` where the dense desktop dashboards want the smaller size). There was no horizontal scroll to fix at any width.

## Manual checks (owner)

1. A real phone and a real tablet, portrait and landscape: scroll every page; nothing scrolls sideways, nothing is cut off, the bottom tab bar never covers the last control.
2. The on-screen keyboard: open Login, Register and the apply dialog; the focused field stays visible.
3. The notch / home bar (safe areas) on an iPhone; the address bar collapsing while scrolling.
4. Thumb reach: the main action of each screen is easy to hit one-handed.
5. Long Vietnamese content: a 60-character job title and a long company name wrap and do not push the layout.
6. The dashboards (`/employer`, `/admin`) on a phone: the bottom navigation sits above the home indicator, the top bar under the status bar, **Khác** opens its sheet, and the last card is not under the bar (UI-06, `docs/design/layout.md`).

## Not covered

Landscape phones (about 740 x 360) and 320 px wide windows are not in the four widths; the checks at 360 cover the smallest common phone.
