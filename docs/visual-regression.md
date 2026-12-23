# Visual regression tests for the component library (UI-18)

A unit test says a button renders; it cannot say the button still _looks_ right after someone changed a token, a Tailwind class or the base CSS. This suite photographs every component of the library and fails when a picture changes without anyone meaning it to.

## 1. What is photographed

`src/gallery/Gallery.tsx` is a page that shows each component in its states, one `<section data-case="...">` per component:

| Case | Components and states |
|---|---|
| `button` (+ focus ring) | six variants, three sizes and the icon size, disabled, loading, block |
| `chip` | seven tones |
| `avatar` | `Avatar` (four sizes, initials, picture), `CompanyAvatar` (three sizes, initial, picture) |
| `logo` | normal, large, on the dark band |
| `skeleton` | `Skeleton`, `JobCardSkeleton`, `JobListSkeleton` |
| `states` | `EmptyState`, `ErrorState`, the four `Notice` tones |
| `field` (+ focus ring) | `TextField` (plain, hint, required, error, disabled), `SelectField`, `TextArea`, `Checkbox`, `DenseInput`, `DenseSelect` |
| `password` | `PasswordField`, `PasswordStrength` at four levels |
| `dashboard-kit` | `PageHead`, `Panel`, `StatCard`, `LinkButton`, `FilterPills`, the table parts, `BarRow` |
| `job-card` | new, expired without salary, long title with a logo and saved |
| `search-bar` (+ focus ring) | empty, filled, keyword-only on phones |
| `dialog-center`, `dialog-sheet`, `confirm-dialog` | the modals, photographed as a whole viewport over a page so the scrim and the shadow are in the picture |

Each is taken **in the light and the dark theme** (`<html data-theme>`) **at desktop (1024 px) and phone (390 px) width**: 80 pictures (20 cases x 2 themes x 2 widths), about 3 MB, in `tests/visual/baselines/` (`<case>.<theme>.<width>.png`). Page layouts (the header, the footer, whole routes) are not in this suite: `dark-check.py`, `reading-check.py`, `glass-check.py` and `csp-browser-check.py` cover the pages.

The gallery is a **second Vite entry** (`gallery.html`, `vite.gallery.config.ts`, `npm run build:gallery` -> `dist-gallery/`). `index.html` does not import it, the production build has one entry, and the Dockerfile builds only that, so it cannot reach `dist/` or the image (`scripts/visual.test.mjs` checks this).

## 2. Run it

```bash
pip install playwright pillow && playwright install chromium     # once
make visual                       # build the gallery, photograph, compare
```

Output is either `all 80 photos match their baselines`, or a list such as `button.dark.phone: 1204 of 45108 pixels differ (2.67 %, the limit is 0.05 %)`. For each failure `test-results/visual/` gets `<name>.actual.png` and `<name>.diff.png` (baseline | actual | the pixels that differ). Open the diff picture and decide:

- **You did not mean it.** It is a regression: fix the code.
- **You did mean it** (a new colour, a new padding). Run `make visual-update`, then **look at the changed pictures** (`git diff --stat tests/visual/baselines`, open them) before you commit them. A baseline nobody looked at protects nothing.

`python3 scripts/visual-check.py button chip` runs only the cases whose name contains one of the words.

## 3. How it stays repeatable

The tool refuses to write a baseline it cannot reproduce: `--update` takes every photo **twice** and writes nothing if two takes differ. What is held still: the browser clock is fixed to 2026-12-17 08:00 (so "Còn 14 ngày" and "Mới" never change), the time zone and locale are fixed, CSS animations are finished and held by Playwright, fonts are the self-hosted files of the build and the page waits for `document.fonts.ready`, and every modal opens on a fresh page (the browser remembers if the last interaction was the keyboard, and that decides whether the close button shows its ring).

A pixel counts as different when a colour channel moves by more than 6 (of 255); a picture fails when more than 0.05 % of its pixels differ, or its size changed. `python3 scripts/visual-check.py --selftest` proves the comparison itself on synthetic images: it sees a border moved by 4 pixels, a filled area in another colour and a changed size, and it ignores a 1-level colour change.

## 4. What it caught when written (deliberate changes, all reverted)

The counts below are from the first 68 pictures. On 2026-12-19 a `Chip` radius change failed 4 of 4 `chip` pictures again, and the 8 `search-bar` pictures were retaken after the search and location icons were added to `SearchBar`.

The gallery is photographed at `/components`, not `/`: `src/gallery/main.tsx` shows the Ember design review at `/` and with `?des07`, and there is no `[data-case]` there.

| Change | Result |
|---|---|
| Button padding `px-5` to `px-6` | 20 of 68 pictures failed |
| `--color-ember` token nudged by a few levels | 32 of 68 failed (every place the colour is used) |
| `Chip` radius `rounded-pill` to `rounded-md` | 20 of 68 failed |

## 5. The limit you must know about

**The baselines belong to the browser that took them.** Another Chromium build, another operating system or another set of system fonts can anti-alias text slightly differently, and then every picture with text fails at once, with small, scattered differences in the diff picture. The baselines were taken in the sandbox that wrote this (Playwright 1.63.0, Chromium headless, Linux). CI pins that Playwright version (`pip install playwright==1.63.0`) so its Chromium matches; the first CI run is the proof that the match is close enough. If CI is red with scattered text-edge differences and the pictures look right:

1. open the failing job's `visual-differences` artifact and check the pictures are right;
2. regenerate **on the CI runner's browser**: temporarily run `python3 scripts/visual-check.py --update` in that job (or locally in a container that matches `ubuntu-latest`) and download `tests/visual/baselines/`;
3. commit them. Do not raise the tolerance to make a red job green: that is how a suite stops seeing real changes.

## 6. Adding a component

Add a `<Case id="...">` to `src/gallery/Gallery.tsx` (and a `focus` attribute if its focus ring matters), run `make visual-update`, look at the new pictures, commit them. `scripts/visual.test.mjs` fails when a component file of `src/components/ui`, `dashboard/kit` or `jobs` is not used by the gallery, when a case lacks any of its four baselines, or when a baseline is left over.

## 7. Not done

- Chromatic or another hosted service: not used. It would add a third party that sees every screen, a token and a paid plan; the local comparison needs none of them. The gallery is plain components, so it can be wrapped in Storybook later without changing the components.
- Hover and pressed states (the focus ring is covered; hover needs a pointer position per control).
- The layout components (`SiteHeader`, `MobileNav`, `SiteFooter`, `AuthLayout`) and the page-level components under `components/admin` and `components/employer`: they need the auth context and the API, and are covered by the page checks above.
