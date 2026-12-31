# JobHot design direction — "Ember" (DRAFT for approval)

Status: **draft, produced from the design board** — satisfies TODO §10 *Step 0* once a human approves it. Board (live, private to its owner): https://claude.ai/artifact/GL9tp5ooP3GVYk5mTLq3pd
Frames here are static HTML exports of that board (`frames/`), for reference and screenshot comparison. They are **not production code**: inline styles, placeholder data, no behaviour.

## 1. Audience
Job seekers in Vietnam (mostly on mid-range phones), employers posting and reviewing, and admins moderating. Reading-heavy pages (job descriptions, salaries, deadlines) and form-heavy flows (register, profile, apply).

## 2. Personality
Warm, energetic, human, trustworthy. "JobHot" = heat and momentum, without looking like a template SaaS or a Google/Apple clone.

## 3. Direction chosen
**Cream ground · near-black ink · one hot orange.** Type-led layout (big serif headlines, few boxes), solid content surfaces, glass only on floating chrome.

Rejected, and why:
- *Original violet + amber* — generic SaaS look; kept only as a fallback.
- *Material 3 stock* — good structure (tokens, states, 48 px targets: **kept**), but the stock look reads as a Google product and MUI conflicts with Tailwind.
- *Full Liquid Glass* — hurts readability and performance on mid-range Android; glass is limited to floating chrome.
- *"Fresh" (teal + lime)* and *"Ink" (monochrome + electric)* — safe/cold respectively; not chosen.

## 4. Colour (contrast measured, WCAG 2.x ratios)
| Role | Hex | Check |
|---|---|---|
| Page / surface | `#FFF8F0` / `#FFFFFF` | — |
| Ink (text) | `#1A1410` | 17.3:1 on cream |
| Muted text | `#5F534A` | 7.1:1 on cream |
| Ember (button bg) | `#FF5A1F` | **ink text on it 5.9:1; white text fails — never use** |
| Ember-deep (orange text/links) | `#B83B08` | 5.4:1 on cream, 5.7:1 on white |
| Ember-soft (chips) | `#FFE6D6` | ember-deep on it 4.8:1 |
| Warn chip | `#FFF1C2` / `#6B4A00` | see tokens.css; recheck in the build |
Rule: orange is a *fill* (with dark text) or, as text, only the deep variant. Colour never carries meaning alone (add icon/text).

## 4b. Dark theme (UI-02, 2026-12-05)

Chosen by the system (`prefers-color-scheme`) and forceable with `<html data-theme="light|dark">`; the DES-07 gallery offers a theme switch. **Measured:** every pair below is checked by `scripts/theme-tokens.test.ts`, and the DES-07 mobile application frame was reviewed in dark mode in Chromium.

Token names are roles, so the dark theme redefines the same names and no component carries a `dark:` class. The orange fill keeps its value, because it already works on dark: it is the one accent that does not flip.

| Role | Dark value | Check |
|---|---|---|
| Page / card / well | `#16110E` / `#221B17` / `#100C0A` | raised = lighter, recessed = darker |
| Ink (text) | `#F6EEE4` | 16.3:1 on the page, 14.8:1 on a card |
| Muted text | `#B8AA9E` | 8.3:1 on the page, 7.5:1 on a card |
| Line / control boundary | `#3A2F29` decorative / `#8C7C6F` | boundary 4.2:1 on a card (needs 3:1) |
| Ember-deep (orange **text**) | `#FF9466` | 7.8:1 on a card, 7.1:1 on an ember-soft chip |
| Chips (soft / text) | warn `#3A2E0B` / `#FFD875`, success `#14301F` / `#6FD08F`, danger `#431815` / `#FF8F86`, info `#14283D` / `#8FC1F2` | each 6.9:1 or better |
| Band (footer, CTA) | `#2B221C`, text `#FFF8F0` | 14.8:1; a step above the page (1.2:1), so it still reads as a band |

**Fixed colours (same in both themes):** `on-ember` (text on the orange fill — ink flips, so `text-ink` on `bg-ember` is wrong in dark and a test forbids it), `on-band`, `danger-solid` and `ember-solid` with `on-solid` (white text on a solid fill), `ember`. **Also theme-aware:** the glass tint (`--glass-rgb` = the page colour), the shadows (black, stronger) and the dialog scrim. **Not redone:** the static frames in `frames/` stay light-only references.

## 5. Typography
Display: **Fraunces** (headings only). UI/body: **Be Vietnam Pro**. Both via self-hosted variable files with the Vietnamese subset. **Verified (rev 2):** both packages are OFL-1.1; with the `latin` + `latin-ext` + `vietnamese` subsets loaded every tested Vietnamese letter exists (the `vietnamese` file alone lacks plain letters like `â á ô ú`), and a 64 px stacked-diacritic render was clean at `line-height: 1.15` (use ≥ 1.25 for all-caps). Still to do: self-host, subset, preload. Scale used on the board: 14/16/18 body, 24/26/36/40/44/64 display.

## 6. Layout, density, shape
8-pt grid; content max-width ≈ 1200 px; cards 16 px radius, controls 14 px, panels up to 32 px; hairline borders (`line`) instead of heavy shadows; generous whitespace on public pages, **denser, flat, glass-free surfaces for employer/admin tables** (see §11).

## 7. Glass rules (floating chrome only)
Allowed: header, mobile bottom nav, sticky summary/apply bar, filter bottom sheet. Forbidden: cards, forms, tables, reading text. Required: solid fallback for `prefers-reduced-transparency` and no `backdrop-filter` support; test blur on a mid-range Android before shipping; keep text ≥ 4.5:1 over the worst-case background. Measured and enforced (DES-08): glass is 88% cream, text on it is `ink` or `muted` only (`ember-deep` fails over a dark backdrop), `scripts/glass-contrast.test.ts` checks the numbers and `scripts/glass-check.py` measures the rendered pixels in Chromium in the glass state, with `prefers-reduced-transparency` and without `backdrop-filter`. The on-device scroll test is `docs/design/glass-device-test.md`.

## 8. Motion, imagery, icons
Short (150–200 ms) ease-out transitions; honour `prefers-reduced-motion`. No decorative circles/gradients. Replace emoji with one line-icon set (e.g. lucide); category icons stored as keys (UI-04: `src/lib/categoryIcons.tsx` draws them, the API accepts only those keys, `backend/db/008_category_icon_keys.sql` converted the old data). The one emoji left in the app is the chat's emoji picker, because there the user types an emoji into a message. Company logos with initials fallback.

## 9. "Must not look generic" rules
1. Headlines are serif and large; no gradient hero.
2. Exactly one saturated colour; orange only for the primary action and "new/urgent" signals.
3. No emoji as icons; no stock illustrations of people at laptops.
4. Cards are white with hairline borders — no coloured left borders, no heavy drop shadows.
5. Glass is the exception, not the surface.

## 10. Frame → route → TODO map
| File | Width | Route | Screen | Fixes / relates to |
|---|---|---|---|---|
| `frames/ember-desktop-home.html` | 1280 px | `/` | Landing / home | BUG-34, NEW-58, NEW-61, NEW-62 |
| `frames/ember-desktop-jobs.html` | 1280 px | `/jobs` | Job search + filters | BUG-10, BUG-15, NEW-34, NEW-35 |
| `frames/ember-desktop-detail.html` | 1280 px | `/jobs/:id` | Job detail + apply panel | BUG-17, NEW-37, NEW-60 |
| `frames/ember-mobile-home.html` | 390 px | `/` | Landing / home (mobile) | NEW-58, NEW-62 |
| `frames/ember-mobile-jobs.html` | 390 px | `/jobs` | Job search (mobile) | NEW-38 |
| `frames/ember-mobile-detail.html` | 390 px | `/jobs/:id` | Job detail (mobile) | NEW-60 |

## 11. DES-07 — interactive design frames

Run `npm run dev` and open `/gallery.html?des07` (or build with `npm run build:gallery` and serve `dist-gallery/` at the web root). The gallery-only entry in `src/gallery/ember/` does not replace the authenticated product routes. Open **DES-07** in the footer or **Bản mẫu DES-07** from the avatar to select any frame or preview loading, empty and retry states. Use the header moon/sun for a forced theme or the gallery selector for system preference. The interactive proposal uses the existing rev 3 theme roles; the logo and typography still require §12b approval.

| Hash after `?des07` | Review path |
|---|---|
| `#applications`, `#saved`, `#profile` | Filter and page through applications. Open a position to save it or confirm withdrawal. Edit a profile, remove or select a PDF; the preview retains only the filename. |
| `#login`, `#register`, `#forgot` | Sign-in, three-step role registration and password reset. Try invalid input before the displayed sample OTP. No credentials sent or stored. |
| `#employer`, `#pipeline`, `#company` | Create or edit a listing, change an applicant stage, update company details. |
| `#admin`, `#users` | Moderate listings or lock accounts; destructive changes require confirmation. Both workspaces are solid and compact, with paired fields on phones. |
| `#403`, `#404`, `#500`, `#privacy`, `#terms`, `#cookies` | Recovery actions, preview-specific policy copy and consent controls. Not production legal text. |

**States:** Tab to see focus; use an unmatched search to clear filters, or the frame selector to retry a simulated failure. A short-lived status toast confirms saves. Disabled states include pagination limits, unchanged profile and incomplete OTP. Local fixtures supply all names, counts and rows. Changes reset on reload except theme and consent. Devicon brand SVGs are examples only; portrait: Unsplash photo `1524504388940-b1c1722653e1`. No job or employer endorsement implied.

**Scope checklist (original brief):**
- Login, register (stepper), forgot-password (OTP), seeker profile/CV/applications.
- Employer dashboard (job editor, applicant pipeline, company) and admin console — dense tables, solid surfaces only.
- States: loading skeletons, empty, error + retry, disabled, focus rings, toasts, confirm dialogs.
- 404/403/500, cookie/consent, privacy/terms.
- Dark mode, real logo/favicon (the flame mark on the board is a placeholder).
- Real copy and real numbers: every `[placeholder]` must come from data; remove any claim you can't back up (NEW-61).

## 12. Open decisions for the owner
- Brand check: is orange too close to competitors in the Vietnamese market?
- Keep the "JobHot" flame mark, or commission a logo?
- Approve Fraunces after the Vietnamese rendering test, or pick a fallback (e.g. a Vietnamese-ready sans for headings).

## 12b. Sign-off record (DES-01) — NOT SIGNED

Only the owner can fill this in; nothing below is approved until a name and date are written here. What is already evidenced, so the three decisions can be made quickly:

| Decision | Evidence in the repo | Still needs the owner |
|---|---|---|
| Colour / brand check | One saturated colour (ember `#FF5A1F`) on cream and near-black; contrast measured and tested (`scripts/theme-contrast`, `glass-contrast`); never white text on the orange fill. | Look at the main Vietnamese job sites side by side (TopCV, VietnamWorks, ITviec, CareerViet, Vieclam24h, CareerLink, Indeed VN, LinkedIn) and say whether orange is distinct enough. **Not checked by Claude**: a web search returned no reliable brand-colour source, so no competitor colour is claimed here. |
| Logo | The flame mark is a placeholder (see §11). | Keep it, or commission a logo. Either way a final SVG replaces `public/` favicon and `Logo.tsx`. |
| Headline font | Fraunces (variable) + Be Vietnam Pro, self-hosted, Vietnamese subsets verified, display line-height rule enforced (DES-02, NEW-80). | Approve Fraunces, or name a fallback. |

- [ ] Brand check approved (orange stays) / changed to: ________
- [ ] Logo: keep the flame placeholder / commission one (owner: ________, due: ________)
- [ ] Headline font: Fraunces approved / replaced by: ________
- Signed: ________ Date: ________

## 13. Review log — revision 2 (2026-11-28)
Reviewed by rendering the six frames (with the real fonts), recomputing contrast, compiling `tokens.css` and checking font glyph coverage. Full list with IDs: `TODO.md` §3g.

**Fixed in this revision:** `tokens.css` compile error (nested `@utility`); added `sunken`, `line-strong`, status colours, `focus` token + `focus-ring` utility and a reduced-motion rule; outlined buttons that lost their border; wrapping "Tìm việc"; misaligned/overflowing search rows; duplicate apply CTAs on desktop detail (side panel now sticky, back link added); static fact tiles recoloured from `ember-soft` to neutral (rule 2 of §9) with the deadline tile as the single warm tile; real icons + `aria-current` on the mobile bottom nav; location field on mobile home; salary promoted to its own 16 px line on every card.

**Confirmed correct:** every contrast ratio in §4 (white on `ember` is 3.1:1 and must stay forbidden).

**Open (design work still to do):** job-search sort/pagination/extra filters and states (NEW-75), link semantics of the card (NEW-76), "Mới"/deadline rules (NEW-77), hero balance (NEW-79), plus everything in §11.


**DES-06 (2026-12-19):** the Home frames now say "Mới đăng gần đây" instead of "Mới đăng hôm nay" (the app lists the latest jobs, not only today's). The app's hero panel also has a "Xem tất cả" link to `/jobs`, which the frame does not draw. Employers and admins see a note instead of the apply panel on Job detail (NEW-60); the frames show the seeker view only. `scripts/frames-check.py` compares the three screens with the frames at 360 / 768 / 1024 / 1440 px.

**NEW-75 (2026-12-24):** the desktop jobs frame gains the "Mức lương" and "Đăng trong" filters. The mobile frame is unchanged: they sit in the filter sheet, which it does not draw.

**NEW-140 (2026-12-25):** the theme now has a switch (system / light / dark) in the footer and on the dashboards (`src/lib/theme.ts`; `src/theme-init.ts` applies it before the first paint). Uploaded company logos sit on the fixed `--color-logo-plate`, and autofilled fields are repainted with the theme's colours. Dark exports of the frames are `screenshots/*-dark.png`, made by `python3 scripts/frames-dark.py`.
