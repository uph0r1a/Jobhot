# JobHot tracker audit — 2026-12-19

**Baseline:** `main` at `e9bbab209c5030f1c3abd56ee035c542b4bd8846`. The redesign was excluded. This audit reconciles the three trackers and checks repository and CI evidence; it does not certify every backend behavior, deployment or historical completion claim.

## Classification rule

- [`COMPLETE.md`](../COMPLETE.md): implemented, verified, and neither the owner nor the agent has anything left to do for that specific scope. A historical note about a different scope is not a second status row.
- [`TEST.md`](../TEST.md): code finished; only owner acceptance, an owner decision, or a check that genuinely needs access or hardware not available to the agent remains. No missing implementation belongs here.
- [`TODO.md`](../TODO.md): missing code, tests to write, or an observed failure that still needs repository-side diagnosis or a fix. Missing local tooling is a blocker, not proof that the implementation is done. Split mixed rows when owner acceptance and engineering work are independent.

## Results

The ID inventory covered all **452 baseline items**. There were no duplicates within a canonical list or overlaps between trackers. `TEST.md` intentionally lists each ID once in the checklist and once in the details; both sections contained the same 93 IDs. `TODO.md` incorrectly summarized that as 91. `COMPLETE.md` also included an old verification hand-off that appeared current; it is now explicitly historical.

| Tracker | Baseline | After reconciliation |
| --- | ---: | ---: |
| TODO | 275 | 289 |
| TEST | 93 | 80 |
| COMPLETE | 84 | 84 |

Thirteen IDs moved from TEST to TODO. No item was promoted to COMPLETE on the strength of a static scan, a successful unrelated CI job, or an old run. `DEP-23` is a new engineering item split from the owner-side host verification in `DEP-12`.

| Finding | Classification change |
| --- | --- |
| **EF migration not implemented.** No `.config/dotnet-tools.json`, EF Design reference or initial migration is checked in; reset and deploy still use SQL patches. TEST itself said the code had not been written. | `MIG-09` returns to TODO. |
| **Backend Release build failed.** GitHub check annotations identify xUnit analyzer errors in four test files (`xUnit2009`, `xUnit2013`). The backend job did not reach its test step. The separate MariaDB database job passed. | `NEW-142` returns to TODO; remaining real-stack acceptance does not count as passed. |
| **API, web and custom Caddy images failed smoke steps.** These are repository failures to diagnose, not merely requests for the owner to run Docker. | `DEP-01`, `DEP-02`, `DEP-18`, `DEP-19`, `DEP-20` return to TODO. Real staging and domain acceptance stay in TEST. |
| **Seed job failed** at `scripts/check-seed.sh`. This is distinct from the green database job and from the historical seed data fixes. | `PRAC-01`, `PRAC-32` return to TODO. Historical SQL fixes `NEW-97` and `NEW-98` are not reopened without evidence they regressed. |
| **Stock Caddy and visual checks failed.** The proxy job stopped at `scripts/smoke-caddy.py`; the visual job stopped at `scripts/visual-check.py`. There are 76 committed baselines. Failure alone does not establish bad screenshots or a Caddy configuration defect. | `NEW-137`, `UI-18` return to TODO. |
| **The secret-scan job failed.** The available check data does not establish whether it found a secret or failed for another reason. | `SEC-26` returns to TODO. Owner-controlled credential decisions remain under `SEC-03` in TEST. |
| **The image-scan job failed** and the in-repo Trivy default is still a tag, not the digest required by the old TEST row. | `DEP-23` in TODO; `DEP-12` retains real-host hardening acceptance in TEST. |
| **Main CI is red.** Nine jobs failed; the PR-only design-frame check was skipped, not failed. | `GO-09` returns to TODO. The existence of the CI gate (`NEW-85`, `NEW-103`) is separate from whether it is green. |

## Evidence and limits

- On the unchanged application baseline, `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm run build` passed. `npm test -- --maxWorkers=4` reported **572 passed, 29 skipped, 61 files**. `npm audit --audit-level=moderate` reported **0 vulnerabilities**. `bash scripts/test-ops.sh` reported **99 passed, 0 failed**; all 13 agent skills were present.
- [GitHub CI for the exact baseline commit](https://github.com/uph0r1a/Jobhot/actions/runs/50444623146) confirms the failed steps above and passing frontend, accessibility, responsive, database, workflow and informational vitals jobs. [Backend check annotations](https://github.com/uph0r1a/Jobhot/actions/runs/50444623146/job/155648693203) identify the analyzer failures before the tests.
- GitHub job metadata and annotations were accessible; downloading full failed-job logs was not. Except for the annotated .NET errors and the missing implementation files, this audit records the **failing step**, not an inferred root cause. It did not rerun GitHub workflows, run local .NET/Docker/MariaDB/Caddy integration tests, deploy anything, or verify real-device or owner-controlled actions.
- The ID inventory is exhaustive across the trackers; the verification is not 452 independent runtime tests. Remaining TEST entries are not an instruction to rerun red CI in place of fixing it. Start with `NEW-142`, then diagnose the other failing jobs from their first errors; use a green run as evidence before asking for production acceptance.

## Follow-up scan

The follow-up covered public discovery, job detail and saved jobs, shared dashboard controls, outbound browser requests, repository checks and tracker membership. It added seven narrowly scoped items. Related backlog items were cross-referenced rather than reopened or duplicated.

| ID | Area | Evidence |
| --- | --- | --- |
| `NEW-148` | Feature | Company discovery derives identities from job display names. Stable company identity and a company-specific job query are not implemented. |
| `NEW-149` | Bug | A focused component probe failed: after an image error, the same `CompanyAvatar` never tries the replacement source. |
| `NEW-150` | Security/privacy | Static review: the Contact page embeds a third-party map with `no-referrer-when-downgrade`; no click-to-load gate exists. This is a privacy-hardening item, not a confirmed data breach. |
| `NEW-151` | Edge case | A component probe failed: page 2 of a list whose total drops to one page loses its navigation controls. This confirms the component behavior, not that every dashboard caller reaches that state. |
| `NEW-152` | Edge case | Static review identified independent asynchronous reads and optimistic writes in `useSavedJobs`. Add deterministic coverage before choosing the fix. |
| `NEW-153` | Quality of life | Employer/admin tabs use local React state; refresh resets the tab. |
| `NEW-154` | Practice | Manual ID and counter checks were needed in both audit passes; automate the structural checks without mistaking them for verification of the code. |

Additional status changes: `SEC-22` and `DES-09` moved from TEST to TODO because their next verification is repository-side work, not an owner acceptance task. `DEP-04` now asks only for staging proxy acceptance; its failing repository smoke prerequisites stay in TODO. `NEW-66` moved from TODO to COMPLETE: a temporary React Testing Library probe received a mocked job-detail 404, followed another link and advanced the fake clock by 2.1 seconds; the new route remained active. The two failing probes above leave the defects open; the temporary probe file was removed and no application code changed.

The final inventory is **297 TODO, 78 TEST, 85 COMPLETE** (460 distinct IDs, including the new findings). Canonical IDs do not overlap, every TEST checklist ID has exactly one detail row, and the displayed counts match. This is a second structural reconciliation and an evidence-based review of concrete status exceptions, not an independent live verification of every row.

## PR #16 rescan

The documentation-only PR run [50453488797](https://github.com/uph0r1a/Jobhot/actions/runs/50453488797) repeated the backend, seed, proxy, visual and image failures. Its secret scan passed, unlike the audited main run; this is new evidence, not a diagnosis of the earlier failure. The PR-only design-sync check also passed. A local fixture supplied four controlled changed-file lists to the real script and confirmed rejection, frame acceptance, exemption acceptance and documentation-only acceptance. `DES-09` moves to COMPLETE; no owner test is needed for that item. No deployment or real-device results changed, so TEST remains at 78.

| Added | Category | Evidence |
| --- | --- | --- |
| `NEW-155` | Feature | Saved jobs are shown as a flat list; private shortlists are a proposed feature. |
| `NEW-156` | Bug | `Saved.tsx` and its bookmark hook independently request the saved list on mount (code review). |
| `NEW-157` | Security/privacy | The mail worker passes transport exceptions to the logger. Potential provider-message disclosure, not an observed incident. |
| `NEW-158` | Edge case | Drop-write queue configuration and failure reporting disagree about what `TryWrite` guarantees (code review; no .NET load test run here). |
| `NEW-159` | Quality of life | Public route changes reset scroll but leave focus unmanaged (code review). |
| `NEW-160` | Practice | A Bash reproduction confirmed a failing command can be masked by `tee` without pipeline failure propagation. The CI check needs explicit handling. |

The Vietnam deadline issue was added to existing `API-03`, not filed twice: with a UTC browser clock at 18:00 UTC, the current date-only construction reports an open deadline while 23:59:59 in Vietnam has already passed. Final inventory: **302 TODO, 78 TEST, 86 COMPLETE**. The structural reconciliation is exhaustive; historical runtime and production claims were not all rerun.

## Repository and session rescan

This pass reviewed the client API contract, session cleanup, saved-job workflows, request rate-limit feedback, and workflow dependencies. Two temporary Vitest probes reproduced client defects using synthetic responses: an HTML response marked HTTP 200 was accepted as a successful POST (`NEW-162`), and an older request returning 401 cleared a newly established session (`NEW-164`). The scratch test file was removed; neither defect was fixed in this documentation PR. The remaining additions are scoped proposals or code-review findings: saved-job comparison (`NEW-161`), server-side sign-out (`NEW-163`), retry guidance (`NEW-165`) and immutable CI action pins (`NEW-166`). Browser-session cleanup in `NEW-56` is complete, but its historical note no longer implies server revocation was finished.

Five repository-owned verification items moved from TEST to TODO: `API-05`, `NEW-138`, `MIG-05`, `SEC-11` and `QOL-26`. These require a working test runner or disposable dev stack, not owner credentials, sign-off or production access. Main and PR CI failures described above remain open; no historical production acceptance was rerun. The current inventory is **313 TODO, 73 TEST, 86 COMPLETE**. The ID and count check covers every row; individual implementation and deployment claims are not certified by that structural check.

Local rerun: `npm test -- --maxWorkers=4` reported 564 passed and 37 skipped across 61 files. Formatting and `git diff --check` passed. The two intentionally failing diagnostic probes were run separately and are not part of that suite result.
