# Accessibility (UI-16)

Target: WCAG 2.2 level AA. Keyboard-complete, a visible focus ring, screen-reader names, reduced motion, text contrast of 4.5:1 or more.

## Automated: `make a11y` (`scripts/a11y-check.py`, CI job `a11y`)

The built app in Chromium, desktop 1280 px and phone 390 px, both themes. It fails on any of:

- **axe** (tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice) on every public page, the auth pages and every employer and admin dashboard tab (24 tabs).
- **Keyboard walk:** the first Tab stop is the skip link; every stop is visible, has a focus indicator, and the ring has 3:1 contrast or more against what is behind it (1146 stops); no keyboard trap.
- **Menus and dialogs:** account menu and phone menu open with Enter, close with Escape (focus goes back to the button); the apply dialog and the phone filter sheet keep focus inside while tabbing in both directions, close with Escape and give focus back to the opener.
- **Error states:** the login error is linked with `aria-invalid` and `aria-describedby`; a toast is a live region.
- **Reduced motion:** with `prefers-reduced-motion: reduce` no animation or transition runs longer than 10 ms and scrolling is not smooth.

Colour contrast of text is part of axe's `color-contrast` rule, so it is checked in both themes (`scripts/dark-check.py` also measures the dark theme).

Run in the background, it takes about 3 minutes. `A11Y_ONLY=<route text>` limits scenarios; `A11Y_JSON=file` writes the findings.

### Found and fixed while writing it

| Finding | Fix |
|---|---|
| Focus ring invisible (1.00:1) on the footer and CTA band in light mode: ring and band were both ink | `.bg-band { --color-focus: #F6EEE4 }` in `tokens.css` |
| Phone menu did not close on Escape | Escape handler and focus back to the toggle in `SiteHeader` |
| No skip link on auth pages and dashboards | shared `SkipLink`, used by all three layouts |
| Avatar file input had no name (critical) | `aria-label` in `Register` |
| Heading levels skipped (h1 then h3) on `/jobs` and `/saved` | `JobCard headingLevel={2}` |
| Phone dashboards had no h1 | `sr-only` h1 in `DashboardShell` |

## Manual checks (owner; a script cannot judge these)

Tick in `TEST.md` row `UI-16`.

1. **Screen reader.** NVDA + Firefox or Chrome on Windows, VoiceOver + Safari on iPhone, TalkBack on Android. Walk: landing page, search and open a job, apply, log in with a wrong password, open the account menu. Check that every control is announced with a sensible Vietnamese name and role, errors are announced when they appear, and the dialog is announced with its title.
2. **Keyboard only, no mouse.** Complete: register, log in, search, apply, save, an employer posting a job, an admin approving one. The ring is always visible; the order follows the reading order.
3. **Zoom and reflow.** 200% browser zoom and a 320 px wide window: no content hidden, no horizontal scroll except tables that scroll in their own box.
4. **Text size.** Set the browser's default font size to Large; nothing overlaps or is cut off.
5. **Images and icons.** Icons that carry meaning have a text name; decorative ones are `aria-hidden`.
6. **Wording.** Link text and button names make sense out of context ("Xem chi tiết" lists should say which job).

A failed manual check goes into `TODO.md` as a bug row.

## Not covered

Voice control, switch access, and a screen reader on the real deployed site are manual only. axe finds about a third of WCAG problems; the list above is the rest.
