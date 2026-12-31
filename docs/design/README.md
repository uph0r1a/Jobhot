# docs/design

- `direction.md` — the design brief (TODO §10 Step 0). Read first.
- `research.md`, `wireframes/`, `review-kit.md`: UI-01 research notes, low-fidelity SVG wireframes of every page group (drawn by `scripts/wireframes.ts`; structure only) and the script for the user review.
- `tokens.css` — Tailwind v4 `@theme` tokens + `glass` utility. **Revision 3** (adds the dark theme, the fixed on-ember/band/solid colours and the motion durations; see `direction.md` §4b). Imported by `src/index.css`.
- `frames/*.html` — static reference exports of the six approved-for-discussion screens (desktop 1280 / mobile 390). Open in a browser; compare your build against them (e.g. Playwright screenshots).
- `screenshots/*.png` — the six frames rendered with the real fonts (revision 2), for before/after comparison.
- Revision log: `direction.md` §13; findings with IDs: `TODO.md` (design rows) and `SCAN_RESULT.md` (the 7th and 8th pass reviews).

## Keeping the frames and the code in sync (DES-09)

Frames are **reference, not the source of truth for behaviour**: behaviour (routing, roles, states, validation) lives in the code and its tests, and a frame is never a reason to change it. What the frames *do* own is how the three public screens look, so when that changes in one place it must change in the other.

| Frame (desktop + mobile) | Code it depicts |
|---|---|
| `ember-*-home.html` | `src/pages/Landing.tsx` (the `/` route), `src/components/jobs/SearchBar.tsx` |
| `ember-*-jobs.html` | `src/pages/Jobs.tsx`, `src/components/jobs/JobCard.tsx` |
| `ember-*-detail.html` | `src/pages/JobDetail.tsx` |
| all six | `docs/design/tokens.css`, `src/index.css`, `src/components/layout/*` (header, footer, mobile nav), `src/components/ui/{Button,Chip,Field,CompanyAvatar,Logo}.tsx` |

Rules:

1. **Change a frame when the design changes, not when the code drifts.** If you change how one of the screens above looks on purpose, edit the matching `frames/*.html` (both the desktop and the mobile file) in the same PR. Re-render the PNG in `screenshots/` if the change is visible, and add a line to the revision log in `direction.md` §13.
2. **If the code differs from a frame by accident, fix the code.** If it differs on purpose, update the frame (rule 1) — never leave the two disagreeing silently.
3. **Say it in the PR.** The PR description must contain exactly one of these lines:
   - `Design sync: frames updated`
   - `Design sync: not needed: <reason>` (a bug fix, a copy change that is not in the frame, logic only, …)
4. Don't copy markup from a frame into the app: frames are inline-style HTML that loads Google Fonts; the app uses Tailwind tokens and self-hosted fonts.

Enforcement: `scripts/check-design-sync.sh` runs on every pull request (the `design-sync` job in `.github/workflows/ci.yml`). It fails when a PR changes one of the code files above without touching `docs/design/frames/` and without the `Design sync:` line. The PR template (`.github/pull_request_template.md`) has the line ready to fill in. If you add a screen to the frames, add its source files to the table above **and** to the `depicted` pattern in the script.

`screenshots/*-dark.png` (NEW-140) are the same frames in the dark theme. Do not edit them by hand: after changing a frame or a colour token, run `python3 scripts/frames-dark.py`.
