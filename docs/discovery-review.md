# Job discovery and tracker review · 2026-12-19

Base: `73d9f37`. Working copy only. The [prior tracker report](tracker-audit-2026-12-19.md) is historical. Counts below apply to numbered records, not references in appendices, implementation notes or checklists.

| File | Base | Final | Meaning |
|---|---:|---:|---|
| TODO | 342 | 371 | Implementation, correction, or engineering verification remains. |
| TEST | 68 | 37 | Owner access, device, production acceptance, or a decision remains. |
| COMPLETE | 86 | 94 | No known outstanding work on this scope. |
| Total | 496 | 502 | Six new IDs, none deleted. |

## Scope and confidence

The ID comparison covered all 496 original items. All 502 current entries are checked by `scripts/trackers.test.mjs` for unique assignment, totals, row numbering and TEST checklist parity. It runs under `npm test`. The test intentionally ignores historical prose. It does not prove a feature works.

The implementation review focused on Landing, Jobs, search inputs, result cards, links, API mapping, JobQueryService, EfJobRepository, the HTTP harness, and the build/test gates. Status review included the TEST plan, the backlog inventory and closed claims, with targeted source checks. Unchanged historical closures retain their prior evidence; this is **not** a fresh independent functional certification of every row, production deployment, security assessment or release approval.

## Status moves

- **TEST → TODO (32):** MIG-03, MIG-03a, SEC-07, SEC-13, SEC-17, SEC-01, SEC-02, SEC-06, SEC-19, SEC-28, NEW-05, NEW-11, NEW-12, NEW-16, NEW-20, NEW-46, NEW-117, BUG-31, BUG-33, DEP-05, NEW-96, NEW-119, SEC-08, GO-03, FEAT-01, BUG-25, BUG-26, BUG-27, BUG-35, GO-08, NEW-51, NEW-134. These require engineering verification using an isolated API, database or browser, not a personal owner decision. Existing code is not declared broken. Prior details and acceptance records are preserved in [the original TEST file](https://github.com/uph0r1a/Jobhot/blob/73d9f37a675cb358939b9263456f6d6398d17b1b/TEST.md). Owner-only production provisioning and real-data acceptance stay in group A.
- **TODO → COMPLETE (8):** BUG-10, NEW-186, NEW-188, NEW-189 (discovery); NEW-154 (tracker validation); NEW-138, API-05 and SEC-11 (the requested local application and UI regressions ran). BUG-10 uses the existing REST client's AbortSignal instead of adding another data-fetching library. Hosted CI is not claimed.
- **TODO → TEST (1):** NEW-79, design acceptance. The implemented alternative is ready for a decision, not pre-approved. No item was promoted from TEST on the owner's behalf.
- **New TODO:** NEW-191 employer mute proposal; NEW-192 remote shortcut semantics; NEW-193 defensive image privacy policy; NEW-194 partial catalog handling; NEW-195 facet counts; NEW-196 search fixture parity. The remote-link discrepancy and catalog ceiling are source observations, not production incidents. NEW-193 is preventive work, not a confirmed vulnerability.

## Evidence

- `npm ci` and `npm run check` with Node 22: typecheck, lint, formatting, Vitest and production Vite build. With built assets present, 582 tests passed and 29 skipped. The number of skips depends on optional artifacts. Four filter regressions failed before the changes, and the later stale-response case failed separately. All six Jobs tests passed after the fixes. Landing link assertions and legacy URL tests pass.
- SDK 10.0.100: `dotnet build -c Release -warnaserror` and `dotnet test -c Release --no-build` from `backend`. The initial restore warning cleared after moving MySqlConnector to 2.6.2. Fixed the missing hosting import and analyzer assertions rather than suppressing diagnostics. 201 application, 80 API and 13 infrastructure tests passed. Added four boundary cases for 64-bit search offsets. EF now avoids an out-of-range Skip. Infrastructure tests here are not MariaDB end-to-end proof.
- Headless Chromium on the built UI with a **separate, read-only sample catalog** in the workspace preview. No horizontal document overflow at 360, 768, 1023, 1024 or 1440 px on Home or Jobs. Below 1024, category selection followed by Escape preserved the URL, Apply narrowed nine example results to three. The sidebar was visible at 1024 and above. Searching Frontend and opening the matching details succeeded. This preview is not the production .NET service. Its sample records are not real vacancies and do not ship in the cloned app.
- Current discovery references: [desktop](design/frames/discovery-home-1440.webp), [phone](design/frames/discovery-home-360.webp), [tablet filter sheet](design/frames/discovery-sheet-768.webp). These supersede the corresponding discovery layouts in the original HTML concepts for this proposal only. Color tokens and the approval process are unchanged.

## Remaining verification

No production data, owner accounts, GitHub deployment, external observability service, Docker stack, MariaDB integration, real phone or screen reader was used. NEW-142 remains open for the database and disposable first-admin check. MIG-05 and MIG-10 retain HTTP and database verification. The remaining owner groups are A (2), B (9), C (1), D (12), E (0), F (5), G (8). Start with the engineering checks before asking for deployment acceptance. Do not interpret a local build as a go-live decision.
