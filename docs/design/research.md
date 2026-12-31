# UI-01: research and wireframes (2026-12-25)

**Status: draft. No real user or stakeholder has seen this.** Their review is the owner's step ([review kit](review-kit.md)).

Wireframes: open [`wireframes/index.html`](wireframes/index.html) in a browser. Each screen is one SVG per width (1440 px and 390 px). To edit them in Figma or Penpot, drag the SVG files into a board; text and shapes stay editable. Source: `node scripts/wireframes.ts`.

## How this was done, and its limits
- **Screen audit:** the built app (`npm run build`, the stub API of `scripts/dark-check.py`) photographed at 1280 and 390 px. Stub data, so content length and counts are not realistic.
- **Desk research:** the pages listed below, read on 2026-12-25. Most are from the United States, some are years old, and **none is a study of Vietnamese job seekers' use of a job site**. Treat them as reasons to test, not as proof.
- **Not done:** interviews, usability sessions, analytics (the site has no users), competitor screen review.

## Who and what for
| Who | Main tasks | Situation (assumed, to confirm in review) |
|---|---|---|
| Job seeker | find a suitable job, judge it, apply, follow the result | mostly a mid-range phone, short sessions |
| Employer | post a job, get it approved, read applicants, move them on | desktop at work, sometimes a phone |
| Admin | approve postings, handle accounts and messages | desktop, repeated work |

## Findings
"Built" means the current app already does it (checked on 2026-12-25). "Proposed" is drawn with a dashed red frame.

| ID | Finding and what it means for the screens | Evidence | In the app |
|---|---|---|---|
| R1 | Show real content first; ask to sign in only when an action needs it, then return the person. | NN/g [login walls](https://www.nngroup.com/articles/login-walls/) (2014) | Built |
| R2 | A missing salary range puts off applicants (60% said they would not apply). Keep salary on every card and first on the detail page; let people filter by it. | [Monster survey](https://www.monster.com/career-advice/research/job-search-dealbreakers), over 1,000 employed US workers, January 2026 | Shown and sortable; filter proposed (`FEAT-08`) |
| R3 | Unclear descriptions deter (51%). Plain, short sections with lists. | same survey | Built; content depends on employers |
| R4 | On a phone, apply several filters as one batch with an apply button. | NN/g [applying filters](https://www.nngroup.com/articles/applying-filters/) (2016) | Built |
| R5 | A returning searcher should be able to keep a search and hear about new jobs. | Judgment | Built on `/jobs` (`FEAT-15`); a dashboard entry is proposed |
| R6 | People need to see how fresh a posting is. | Judgment, to test | A "Mới" badge only; date proposed |
| R7 | Say what happens after applying and show where each application stands. | Judgment, to test | Status chip built; steps proposed (history needs `FEAT-03`) |
| R8 | The main action stays reachable while reading a long description on a phone. | Judgment | Built |
| R9 | A long or complicated application process deters (45%), and most people who start an application do not finish it. Keep sign-up and apply short. | Monster survey above; [SHRM, 2022](https://www.shrm.org/topics-tools/news/talent-acquisition/people-92-never-finish-online-job-applications), citing Appcast (about 92% do not finish, US) | Built: two-step sign-up, apply from the job page |
| R10 | `/account` is headed "Thư viện CV" although the menu says "Hồ sơ của tôi", and holds the CV library and the whole profile form in one long page. | Screen audit | Proposed: one heading, two tabs |
| R11 | Dashboards should lead to the next piece of work, not only show totals. | Judgment | Built in part |
| R12 | Reviewing applicants should not lose the list position. | Judgment | Built |
| R13 | Destructive moderation actions need a confirmation. | Judgment (error prevention) | Built |

## Audit notes outside the wireframes
- On a 390 px phone the employer overview is 701 px wide inside its scroll area: long job titles are not cut, and part of each panel is off screen (`NEW-218`). `responsive-check.py` measures the document, not this inner area, so it passes.
- `/saved` and `/applications` use about two thirds of the desktop width. Not proposed as a change; ask in review.
- Market context only, not used for a screen decision: the [TopCV recruitment report 2025-2026](https://insights.topcv.vn/recruitment-report-2025-2026-eng) public summary gives no job-search behaviour data.
