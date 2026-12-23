// VER-05: a preview / staging build must never be pointed at production data.
//
// Runs as `prebuild` (so `npm run build` and every host's build command go through it). On a normal or production build it does
// nothing. When the build is a preview, it refuses to continue unless the API addresses are explicit, https, and not on the
// production list. Host-agnostic: it reads the variables Vercel (VERCEL_ENV), Netlify (CONTEXT) and a generic DEPLOY_ENV set.
//
// Configure in the hosting dashboard (never in a committed file):
//   PRODUCTION_API_ORIGINS  comma-separated origins of the production API, e.g. https://jobhot.example
//   VITE_API_BASE  for the Preview scope: the STAGING API (DEP-15), e.g. https://staging.jobhot.example/api/v1
//   or, when the host proxies the API (Vercel, VER-03): API_ORIGIN = the STAGING API origin, and VITE_API_* left empty/relative.
import { pathToFileURL } from 'node:url';

const PREVIEW_CONTEXTS = new Set(['deploy-preview', 'branch-deploy']);

export const isPreviewBuild = (env: any) => env.DEPLOY_ENV === 'preview' || env.DEPLOY_ENV === 'staging' || env.VERCEL_ENV === 'preview' || PREVIEW_CONTEXTS.has(env.CONTEXT ?? '');

const originOf = (value: any) => {
    try {
        return new URL(value).origin.toLowerCase();
    } catch {
        return null;
    }
};

/** Returns the list of problems (empty = fine). `env` is a plain object, so tests need no process state. */
export const checkPreviewApi = (env: any) => {
    if (!isPreviewBuild(env)) return [];

    const production = new Set(
        (env.PRODUCTION_API_ORIGINS ?? '')
            .split(',')
            .map((entry: any) => originOf(entry.trim()))
            .filter(Boolean),
    );
    const problems = [];
    if (production.size === 0) {
        problems.push('PRODUCTION_API_ORIGINS is not set, so a preview cannot be checked against production. Set it (comma-separated origins) in the host settings.');
    }

    // Proxy mode (VER-03): the browser talks to a relative path and the host forwards it to API_ORIGIN, so API_ORIGIN is what must be
    // staging, and an empty or relative VITE_API_BASE is correct.
    const proxyOrigin = (env.API_ORIGIN ?? '').trim();
    const proxied = proxyOrigin !== '';
    if (proxied) {
        const origin = originOf(proxyOrigin);
        if (origin === null || !origin.startsWith('https://')) problems.push(`API_ORIGIN must be an absolute https URL (got "${proxyOrigin}").`);
        else if (production.has(origin)) problems.push(`API_ORIGIN points at the production API (${origin}). Previews must proxy to the staging API.`);
    }

    for (const name of ['VITE_API_BASE']) {
        const value = (env[name] ?? '').trim();
        if (proxied && (value === '' || value.startsWith('/'))) continue;
        if (!value) {
            problems.push(`${name} is empty: a relative path would hit whatever API this host proxies (possibly production). Set it to the STAGING API for the Preview scope.`);
            continue;
        }
        const origin = originOf(value);
        if (origin === null || !origin.startsWith('https://')) {
            problems.push(`${name} must be an absolute https URL (got "${value}").`);
        } else if (production.has(origin)) {
            problems.push(`${name} points at the production API (${origin}). Previews must use the staging API.`);
        }
    }
    return problems;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const problems = checkPreviewApi(process.env);
    if (problems.length > 0) {
        console.error('preview-guard: refusing to build a preview that could reach production data (VER-05):');
        for (const problem of problems) console.error(`  - ${problem}`);
        process.exit(1);
    }
    console.log(isPreviewBuild(process.env) ? 'preview-guard: preview build uses a non-production API - OK.' : 'preview-guard: not a preview build - nothing to check.');
}
