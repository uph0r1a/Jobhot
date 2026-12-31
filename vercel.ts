// Vercel project configuration (VER-01, VER-03). Replaces vercel.json.
//
// Why this is a `routes`-only config: Vercel rejects a config that has `routes` together with `rewrites`, `redirects`, `headers`,
// `cleanUrls` or `trailingSlash` ("invalid_mixed_routes"), and the API proxy needs a request-header transform, which only exists
// on a route. So the SPA fallback and the cache headers are routes too (the conversion @vercel/config applies itself).
// Only one of vercel.ts / vercel.json may exist. Evaluated by Vercel while it builds; no environment value is read here: the
// `$API_ORIGIN` / `$ORIGIN_SECRET` placeholders are filled in by Vercel's routing layer from the project's environment variables
// of the deployment's scope (Preview scope = the STAGING API), see docs/vercel-api-proxy.md.
//
// The objects below are written out in the shape `@vercel/config` emits for `routes.rewrite(..., { requestHeaders, respectOriginCacheControl })`.
// The package itself is NOT a dependency: its current release pulls in a vulnerable path-to-regexp and fails `npm audit` (the CI gate).
//
// Environment (Vercel project settings, per environment):
//   API_ORIGIN     https origin of the API, no path, no trailing slash
//   ORIGIN_SECRET  32+ random characters; sent to the API as `x-origin-secret`, replacing anything the visitor sent
// scripts/vercel-proxy-guard.ts (prebuild) fails a Vercel build when either is missing or malformed.

/** The fields of a Vercel route that this file uses (https://vercel.com/docs/project-configuration/vercel-json#routes). */
type Route = {
    src?: string;
    dest?: string;
    handle?: 'filesystem';
    has?: { type: 'header'; key: string; value: string }[];
    status?: number;
    continue?: boolean;
    headers?: Record<string, string>;
    env?: string[];
    transforms?: { type: string; op: string; target: { key: string }; args: string; env?: string[] }[];
    respectOriginCacheControl?: boolean;
};

/** Sends the request to the API with the shared secret in `x-origin-secret`, replacing any value the visitor supplied. */
const proxy = (src: string, dest: string): Route => ({
    src,
    dest,
    transforms: [{ type: 'request.headers', op: 'set', target: { key: 'x-origin-secret' }, args: '$ORIGIN_SECRET', env: ['ORIGIN_SECRET'] }],
    // Never let Vercel's CDN cache a proxied (possibly authenticated) answer, whatever the API's headers say.
    respectOriginCacheControl: false,
    env: ['API_ORIGIN'],
});

/**
 * UI-14: the addresses the app answers (a copy of src/routes/paths.ts; scripts/client-paths.test.ts keeps the two equal). A request that matches none of them and is no file gets the
 * 404 page with status 404 instead of the shell with status 200. `:id` is one path segment; a trailing slash is allowed.
 */
export const CLIENT_PATHS = [
    '/',
    '/jobs',
    '/jobs/:id',
    '/viec-lam/:slug',
    '/companies',
    '/companies/:id',
    '/alerts/unsubscribe',
    '/contact',
    '/about',
    '/privacy',
    '/verify-email',
    '/terms',
    '/overview',
    '/saved',
    '/applications',
    '/notifications',
    '/messages',
    '/account',
    '/settings',
    '/login',
    '/register',
    '/forgot-password',
    '/employer',
    '/admin',
    '/dashboard',
    '/home',
] as const;
const clientRoutePattern = `^(?:${CLIENT_PATHS.filter((path) => path !== '/')
    .map((path) => path.replace(/:[a-z]+/g, '[^/]+'))
    .join('|')}|/)/?$`;

/** FEAT-35: crawlers and link-preview bots that get the API's job page. The same list is in deploy/Caddyfile (scripts/seo-routing.test.ts). */
export const BOT_AGENTS = ['Googlebot', 'bingbot', 'facebookexternalhit', 'Facebot', 'ZaloBot', 'Twitterbot', 'LinkedInBot', 'Slackbot', 'TelegramBot', '^WhatsApp/', 'Applebot'];
// Vercel matches the whole header value and is case sensitive, so each name is listed as the bot writes it.
const botAgent = `(${BOT_AGENTS.map((name) => (name.startsWith('^') ? name.slice(1) : `.*${name}`)).join('|')}).*`;
const toBot = (route: Route): Route => ({ ...route, has: [{ type: 'header', key: 'user-agent', value: botAgent }] });

export const config = {
    framework: 'vite',
    buildCommand: 'npm run build',
    outputDirectory: 'dist',
    routes: [
        // API first: these paths are never answered with the HTML shell (and no static file lives at them).
        proxy('^/api/(.*)$', '$API_ORIGIN/api/$1'),
        toBot(proxy('^/(?:jobs/|viec-lam/(?:[^/]*-)?)([0-9]+)/?$', '$API_ORIGIN/seo/jobs/$1')),
        proxy('^/(sitemap(?:-pages|-jobs)?\\.xml)$', '$API_ORIGIN/$1'),
        // Hashed build output: cache for a year.
        { src: '^/assets/(.*)$', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
        // Real files (index.html, manifest.json, favicon.ico, robots.txt) are served as they are; everything below only runs when no file matched.
        { handle: 'filesystem' },
        // VER-01: a client route is answered with the shell, so a refresh on /jobs/12 works. The shell revalidates, so a new deploy is picked up at once.
        // FEAT-33: prerendered pages have their own file ("/" is index.html, served above).
        { src: '^/(jobs|companies|about|contact)/?$', headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' }, dest: '/$1/index.html' },
        { src: clientRoutePattern, headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' }, dest: '/app-shell.html' },
        // UI-14: anything else is a real 404: the same shell (dist/404.html, written by the build), which draws the 404 page, with status 404 and noindex.
        { src: '^/.*$', status: 404, headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' }, dest: '/404.html' },
    ] satisfies Route[],
};
