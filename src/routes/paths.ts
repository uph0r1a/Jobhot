/**
 * Every address the app answers (UI-14). The servers use it to tell a client route (index.html, status 200) from an unknown address (the 404 page, status 404):
 *   - vercel.ts       the same list, written as one route pattern (it must stay free of imports, so it carries its own copy)
 *   - deploy/Caddyfile the `@client` matcher
 * `scripts/client-paths.test.mjs` fails when this list, routes/index.tsx, vercel.ts and the Caddyfile disagree. Add a route here first.
 */
export const CLIENT_PATHS = [
    '/',
    '/jobs',
    '/jobs/:id',
    '/companies',
    '/contact',
    '/about',
    '/privacy',
    '/terms',
    '/saved',
    '/applications',
    '/messages',
    '/account',
    '/login',
    '/register',
    '/forgot-password',
    '/employer',
    '/admin',
    '/dashboard',
    '/home',
] as const;
