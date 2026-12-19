# Jobhot status review

Baseline: `uph0r1a/Jobhot` at `c4cafa82e0d26caf71816ba44d4850f0f3bcc30c` (574 tracked files). Local changes only.

## Result

| Tracker | Before | After | Inclusion rule |
| --- | ---: | ---: | --- |
| TODO | 343 | 378 | Implementation, repository fixes or test code still needed |
| TEST | 68 | 38 | Only operator access, an external decision, device or sign-off remains |
| COMPLETE | 97 | 101 | Verified for the stated scope with nothing left to do |

All 508 original IDs retained exactly once. 36 moved, 472 stayed in place and 9 were added. TEST details mirror its checklist; they are not additional tasks. Earlier audit reports and the delivery log reflect their own baselines.

## Why the rows changed

- The earlier NEW-201 note said section A had moved, but it still contained 22 entries. The SDK, database and a browser are not inherently owner dependencies. 21 former A rows and all 10 former E rows now specify regression coverage against a disposable stack. The existing HTTP harness uses in-memory services. These moves do not mean the implementations were removed or their original defects reproduced. Reuse existing tests, add missing real-stack assertions and record the result. Original manual procedures remain in `git show c4cafa8:TEST.md`.
- NEW-96 stays in TEST only for phone autofill. GO-06 goes to TEST for actual first-admin provisioning. GO-07 keeps external approvals and staging rehearsal. Their engineering counterparts are NEW-210, NEW-211 and NEW-209 respectively. DEP-22 no longer asks the operator to rerun local unit tests.
- NEW-27: four new passing cases in `src/pages/Contact.test.tsx`, using jsdom and mocked fetch through the real REST helper. This closes only false success after offline, 429 or 500 failures and rating error handling. It is not evidence for production delivery.
- PRAC-13: lazy routes, Suspense and the route error boundary in `src/routes/index.tsx`, separate production chunks and passing system tests. Budget enforcement remains NEW-94.
- MIG-05: the earlier tracker audit records a successful build, application tests and 188/188 HTTP harness cases under NEW-142. This is prior evidence, not a new local .NET run. Real EF queries belong to MIG-10. NEW-201 closes the tracker reclassification itself.

## New work

- NEW-203: optional rating comment. `src/pages/Contact.tsx` sends the score only; `backend/src/JobHot.Application/Feedback/FeedbackService.cs` accepts a comment and `src/components/admin/RatingsTab.tsx` displays it.
- NEW-204 and NEW-206: the score and text inputs remain editable while requests are pending. The success UI reads mutable state or resets it. These are static findings with deferred-response acceptance cases, not observed production incidents.
- NEW-205: defensive privacy hygiene for browser-test output. This is a recommendation, not evidence of disclosure.
- NEW-207: surface the service's 100/5,000 limits on the form. NEW-208: compare IDs and require evidence on transitions, beyond the existing structural checks.
- NEW-209 to NEW-211: persistence, cooldown and bootstrap regression cases split from external acceptance as described above.

## Verification and limits

`npm ci --ignore-scripts --no-audit --no-fund` restored the lockfile. Final `npm run check` passed TypeScript, ESLint, Prettier, Vitest (619 passed, 29 skipped, 67 files) and Vite production build. The initial run had 607 passes and 37 skips; built-output tests can run after dist exists. Do not count all newly passing tests as new coverage. Use Vitest, not Node's standalone test runner, for the script suites. `python3 scripts/check-trackers.py`, all four tracker tests, baseline ID comparison and `git diff --check` passed.

The ID reconciliation is exhaustive; behavioral verification is not. Source review focused on feedback, routing, service contracts, test infrastructure and status contradictions. Existing historical closures without conflicting evidence were retained, not independently recertified. No local .NET, MariaDB, Docker, hosted deployment, physical-device, legal or production acceptance run. No vulnerability assessment. No remote changes. Treat legacy PHP observations as historical unless independently confirmed on the active stack.

## ID movement ledger

- TEST → TODO: `MIG-03`, `MIG-03a`, `DEP-05`, `FEAT-01`, `SEC-08`, `BUG-25`, `BUG-26`, `BUG-27`, `BUG-35`, `NEW-51`, `NEW-134`, `NEW-05`, `NEW-11`, `NEW-12`, `NEW-16`, `NEW-20`, `NEW-46`, `NEW-117`, `BUG-31`, `BUG-33`, `NEW-119`, `SEC-07`, `SEC-13`, `SEC-17`, `SEC-01`, `SEC-02`, `SEC-06`, `SEC-19`, `SEC-28`, `GO-03`, `GO-08`.
- TODO → TEST: `GO-06`.
- TODO → COMPLETE: `MIG-05`, `NEW-27`, `PRAC-13`, `NEW-201`.
- Added → TODO: `NEW-203`, `NEW-204`, `NEW-205`, `NEW-206`, `NEW-207`, `NEW-208`, `NEW-209`, `NEW-210`, `NEW-211`.
