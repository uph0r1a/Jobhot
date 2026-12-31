# Testing

| Layer | Tool | Where | Run |
|---|---|---|---|
| Functions, hooks, components | Vitest + React Testing Library | `src/**/*.test.ts(x)` | `npm test` |
| API mocks | MSW (`src/test/msw.ts`) for new tests; older tests use `src/test/fetchMock.ts` | same | `npm test` |
| Browser journeys on a fake API: login, search, apply, post and approve | Playwright | `scripts/flows-e2e.py` | `npm run build && python3 scripts/flows-e2e.py` |
| Post, approve, apply on the real API and MariaDB | Playwright | `scripts/moderation-e2e.py` | see the script's header |

Prefer the lowest layer that can catch the bug. A browser journey is for screens that must work together.
