import { ROUTES, type RoutePath } from './manifest';

/**
 * Every address the app answers (UI-14). The servers use it to tell a client route (index.html, status 200) from an unknown address (the 404 page, status 404):
 *   - vercel.ts       the same list, written as one route pattern (it must stay free of imports, so it carries its own copy)
 *   - deploy/Caddyfile the `@client` matcher
 * `scripts/client-paths.test.ts` fails when this list, routes/index.tsx, vercel.ts and the Caddyfile disagree. The list itself is the route manifest: add a route there first.
 */
export const CLIENT_PATHS = Object.keys(ROUTES) as RoutePath[];
