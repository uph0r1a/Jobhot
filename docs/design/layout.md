# Layout shells (UI-06)

Three shells and one rule set. A page never draws its own frame: it renders inside one of these.

| Shell | File | Used by | Chrome |
|---|---|---|---|
| **Public** | `src/components/layout/PublicLayout.tsx` | landing, jobs, job detail, companies, about, contact, legal, and the seeker pages (`/overview`, `/saved`, `/applications`, `/messages`, `/account`) | floating glass header (sticky), footer, and on phones for visitors and seekers a floating glass bottom tab bar (`MobileNav`) |
| **App** | `src/components/dashboard/DashboardShell.tsx` | `/employer`, `/admin` | flat, solid, glass-free. From 1024 px: a 16 rem sidebar and a content area that scrolls on its own. Below 1024 px: a sticky top bar and a bottom navigation |
| **Auth** | `src/components/layout/AuthLayout.tsx` | `/login`, `/register`, `/forgot-password` | from 1024 px a dark brand panel (5fr) beside the form (6fr); below that the logo above the form |

System pages (`SystemPage`) and the first-load fallback use the same container rules.

## Container widths

Set in `src/index.css` (`@theme`), used as `max-w-*`. Do not write a pixel width in a page (`scripts/layout-rules.test.ts` fails on `max-w-[1200px]`, `[1280px]`, `[760px]`).

| Class | Width | For |
|---|---|---|
| `max-w-page` | 75rem (1200 px) | a content page: lists, detail, account, saved, applications, contact |
| `max-w-wide` | 80rem (1280 px) | the header and the landing hero bands (they carry their own `px-5` / `md:px-12`) |
| `max-w-reading` | 47.5rem (760 px) | a single-column text page (legal, about copy) |
| `max-w-md` / `max-w-xl` | 28 / 36 rem | a form column (`AuthCard`, wide form = `xl`) |

The page gutter is `px-page`: 1 rem below 768 px, 3 rem from 768 px, and never less than the left/right safe-area inset (landscape notch). Use `mx-auto max-w-page px-page`.

The App shell is fluid: its content area has no maximum width, because tables and candidate lists use the room. The page inside a tab limits its own text width.

## Grid rules

- Mobile first: one column; add columns at `sm` (640), `md` (768), `lg` (1024), `xl` (1280), never at an in-between width.
- Card lists: 1 column on a phone, 2 from `sm`, 3 from `lg` (4 from `xl` only for compact tiles such as industries and stat cards).
- Main plus aside (job detail, account): one column below `lg`; from `lg` a main column and a fixed-width aside, the aside sticky (`lg:sticky lg:top-28`, below the 4 rem header and its gap).
- Gaps: `gap-3` inside a card, `gap-4` between cards on a phone, `gap-6` from `md`. Page sections are spaced by `pb-16` (landing bands `md:pb-[72px]`).
- Auth: `lg:grid-cols-[5fr_6fr]` and nothing else.

## Sticky and fixed behaviour

| Element | Behaviour | Offset |
|---|---|---|
| Public header | `sticky top-0 z-40`, glass | `pt-[max(0.75rem, env(safe-area-inset-top))]` |
| Public bottom tab bar (`MobileNav`) | `fixed`, `z-40`, phones only, hidden on `/messages` and job detail (which bring their own bar) | `pb-[max(0.5rem, env(safe-area-inset-bottom))]`; the page keeps `pb-28` |
| Job detail apply bar | `fixed` bottom, phones only | `pb-[max(1rem, env(safe-area-inset-bottom))]` |
| App top bar (phones) | `sticky top-0 z-30` | `pt-safe` |
| App bottom navigation (phones) | `fixed inset-x-0 bottom-0 z-40`, solid | `pb-safe`; the content ends with a spacer of `4.5rem + inset` |
| App sidebar and header (from `lg`) | the frame is `h-dvh`; only `<main>` scrolls | none |
| Bottom sheets (`Dialog variant="sheet"`) | docked to the bottom | `pb-[max(1.5rem, env(safe-area-inset-bottom))]` |

z-order: content < 30 (app top bar) < 40 (headers, bottom bars) < dialogs (the native `<dialog>` top layer) < toasts.

## Safe areas

`index.html` (and `gallery.html`) declare `viewport-fit=cover`. Without it `env(safe-area-inset-*)` is always 0 on iOS and every rule above does nothing. The tokens are `pt-safe` / `pb-safe` (utilities in `index.css`) and the `max(…, env(…))` forms above. A new fixed bar must add one of them.

Full-height frames use the dynamic viewport unit (`min-h-dvh`, `h-dvh`), not `min-h-screen` / `h-screen` (`100vh` is taller than the visible area while a phone's address bar is showing).

## App shell: phone navigation

Up to 5 sections: all in the bottom bar (label = `shortLabel ?? label`). More than 5: the first 4 and a **Khác** button that opens a bottom sheet with the rest; Khác looks active when the open section is in the sheet. Give a tab a `shortLabel` when its label is longer than about 10 characters.
