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
// scripts/vercel-proxy-guard.mjs (prebuild) fails a Vercel build when either is missing or malformed.

/** The fields of a Vercel route that this file uses (https://vercel.com/docs/project-configuration/vercel-json#routes). */
type Route = {
    src?: string;
    dest?: string;
    handle?: 'filesystem';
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

export const config = {
    framework: 'vite',
    buildCommand: 'npm run build',
    outputDirectory: 'dist',
    routes: [
        // API first: these paths are never answered with the HTML shell (and no static file lives at them).
        proxy('^/api/(.*)$', '$API_ORIGIN/api/$1'),
        // Hashed build output: cache for a year.
        { src: '^/assets/(.*)$', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
        // Real files (index.html, manifest.json, favicon.ico, robots.txt) are served as they are; everything below only runs when no file matched.
        { handle: 'filesystem' },
        // VER-01: every other path is a client route, so a refresh on /jobs/12 is not a 404. The shell revalidates, so a new deploy is picked up at once.
        { src: '^/(?!(?:api|server)(?:/|$)).*$', headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' }, dest: '/index.html' },
    ] satisfies Route[],
};
