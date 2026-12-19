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

## Workflow and deployment rescan

This local-only pass reviewed authentication continuation, shared dialogs, seeker application history, Caddy logging and frontend CI sequencing. It added six findings:

| ID | Category | Evidence |
| --- | --- | --- |
| `NEW-167` | Feature | Application workflow has an interview state but does not provide scheduling or calendar export. |
| `NEW-168` | Bug | Code review: registration receives a return destination from the login prompt, but its successful signup action navigates to sign-in without carrying the destination onward. |
| `NEW-169` | Security/privacy | Code review: the Caddy log filter masks addresses and deletes headers but has no query-string stripping rule. No production log contents were inspected. |
| `NEW-170` | Edge case | A temporary Vitest component probe reproduced loss of the shared body scroll lock when one of two mounted dialogs was removed. The probe was removed after recording the result. |
| `NEW-171` | Quality of life | The seeker application list displays statuses but does not filter or sort by them or recency. |
| `NEW-172` | Practice | CI runs frontend tests before building. Building first locally ran eight additional output-dependent tests: 572 passed and 29 skipped, compared with 564 passed and 37 skipped without the build on the preceding pass. |

`API-04` and `MIG-10` returned to TODO: verification on a disposable API or MariaDB stack with repository fixtures is engineering work, not owner acceptance. No additional item was promoted to COMPLETE; only the structural and explicitly verified findings above were changed. The current inventory is **321 TODO, 71 TEST, 86 COMPLETE**. All **478 IDs** are unique across the three trackers, and the TEST checklist and detail rows match. Production and historical runtime claims have not all been rerun. No PR was created or updated for this pass.

## Employer, storage and repository rescan

This pass focused on employer list transitions, stored-file lifetime, and repository guard behavior. It added six items, one per requested category:

- **Feature (`NEW-173`):** reuse an existing posting as a draft without copying moderation or applicant state.
- **Bug (`NEW-174`, reproduced):** after loading employer jobs, selecting a different status and returning a mocked 500 leaves stale rows under the new filter without the error. The temporary component probe was removed; the fix remains open.
- **Security/privacy (`NEW-175`, code review):** avatar responses are publicly cacheable for one year; decide and test the expiry/purge policy separately from origin-side deletion. No real cache or production disclosure was observed.
- **Edge case (`NEW-176`, code review):** a concurrent deletion between an existence check and an asynchronous file read needs explicit missing-file handling.
- **Quality of life (`NEW-177`):** add title search across employer-owned postings rather than limiting the dashboard to status filters.
- **Practice (`NEW-178`, reproduced):** the skill presence script exited successfully with a required mirror missing in a temporary fixture. It warned about the difference but did not enforce parity. No vendored skill was changed.

`DEP-06` moved from TEST to TODO: least-privilege account verification can use a disposable test stack and synthetic data, so it is not exclusively an owner action. No COMPLETE row changed. The resulting inventory is **328 TODO, 70 TEST, 86 COMPLETE**. The rules and ID structure were reconciled across all 484 items; historical deploys and production claims were not independently rerun. This pass remains local.

## Contact forms and test isolation rescan

This local pass examined the contact inbox, reusable fields, local storage defaults and the client test harness. It added six TODO items: administrator inbox triage (`NEW-179`), dangling form-description references (`NEW-180`), private file permissions (`NEW-181`), debounced inbox search/paging (`NEW-182`), rating keyboard behavior (`NEW-183`) and strict handling of unmatched fetch fixtures (`NEW-184`).

A temporary Testing Library probe reproduced `NEW-180`: a field with both a hint and an error had an `aria-describedby` token pointing to an absent hint element. The fixture was removed after verification. The file-permission item records a static hardening observation only; production permissions were not inspected. The other findings are code-review observations and the inbox triage item is a product proposal, not a defect in the existing read-only workflow.

`BUG-14` moved from TEST to TODO because its remaining recommendation verification uses an isolated test stack. `GO-06` in TEST now states only production administrator provisioning and acceptance; the disposable CLI check is tracked under `NEW-142`. No COMPLETE row changed. The three trackers now hold **335 TODO, 69 TEST, 86 COMPLETE**. All **490 IDs** were checked for duplicate status assignments and exact TEST checklist/detail alignment. No PR action or production verification was performed.

## Job discovery and deployment contract rescan

This local pass reviewed search controls at mobile/tablet breakpoints, filter URL encoding, retention execution and deployment smoke checks. It added six items: follow employers (`NEW-185`), mobile filter confirmation (`NEW-186`), least-privilege retention credentials (`NEW-187`), delimiter-safe facet URLs (`NEW-188`), tablet filter access (`NEW-189`) and paginated response validation at deploy time (`NEW-190`). The six entries include a product proposal and code-review findings, not six reproduced defects.

A temporary Testing Library probe reproduced `NEW-186`: closing the mobile filter sheet without confirming left the selected category active and removed the other mocked listing from the result list. The scratch test was removed; fixes remain in TODO. The tablet gap and delimiter ambiguity were identified from the component classes and URL codec, not a real-device run. No production retention credentials were inspected.

`SEC-05` moved from TEST to TODO because current public visibility can be verified with repository-owned fixtures and a disposable stack. COMPLETE is unchanged. The structural inventory now holds **342 TODO, 68 TEST, 86 COMPLETE** with **496 distinct IDs** and matching TEST checklist/detail rows. No commit, push, new PR or live preview was made for this pass.

## Sandbox verification and rule re-audit (second 2026-12-19 pass)

This pass installed the .NET 10 SDK (`dotnet-install.sh`, no root) and MariaDB 10.11 in the agent sandbox, so work that earlier passes filed as "needs a machine with the SDK and a database" could be run instead of handed to the owner.

| Check | Result |
| --- | --- |
| `npm run typecheck`, `lint`, `format:check`, `build` | pass |
| `npm test` | 564 passed, 37 skipped, 61 files (skips depend on installed tools: `NEW-198`) |
| `npm audit` | 0 vulnerabilities |
| `bash scripts/test-ops.sh` | 99 passed, 0 failed |
| `bash scripts/reset-db.sh` on MariaDB 10.11 | seed and patches import cleanly (the CI "Seed job" failure did not reproduce here) |
| `dotnet build backend/JobHot.slnx -c Release` before | **failed**: 20 errors (xUnit2009/2012/2013 and `CS1061` `UseUrls`), as CI reported |
| same, after the fix (`NEW-142`) | 0 errors |
| `dotnet test` | 13 + 197 + 80 passed (+1 DB-backed test when `JOBHOT_TEST_DB` is set), 0 failed |
| `bash backend/tests/run-e2e.sh` | 188/188 passed |
| `dotnet list package --vulnerable` | `MySqlConnector` 2.4.0 moderate (GHSA-473q-m89c-ghf8); fixed by pinning 2.6.2 (`SEC-22`) |
| Real API on MariaDB, probes | search wildcards and SQL-looking input are safe; forged and `alg:none` tokens give 401; candidate gets 403 on admin and employer routes; rate limit answers 429 after about 10 auth calls |

### Status changes

- **To COMPLETE (4):** `NEW-142`, `SEC-22`, `BUG-18` (deadline enforcement, reproduced then fixed, with a database-backed test) and `NEW-138`.
- **From TEST to TODO (24, all of section A):** they only need the .NET SDK and MariaDB, which the agent now has. None is marked verified without a run; `MIG-03` and `MIG-03a` carry a progress note. TEST keeps only what needs Docker, GitHub, the real host, a real phone or an owner decision.
- **New rows (12):** `NEW-191` to `NEW-202` (weak passwords, past seed deadlines, silent role coercion, inconsistent errors, uncacheable public reads, HTML in names, DB tests in CI, silent skips, bootstrap script, package currency, TEST re-triage, tracker check in CI).
- **Counts:** the headers in `TODO.md` claimed 342 / 68 / 86, this file's previous section 302 / 78 / 86. The rows were 342 / 68 / 86 at the start of the pass; they are now **374 / 44 / 90**, checked by `scripts/check-trackers.py`.

### Not done

Docker, Caddy images, the visual-regression and accessibility jobs (need Chromium), real hosting and real devices were not run. Section E of `TEST.md` may be runnable with Playwright here (`NEW-201`).
