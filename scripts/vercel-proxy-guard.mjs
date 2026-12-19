// VER-03: on Vercel the API is reached through a same-origin proxy (vercel.ts routes send /api/* and /server/index.php to
// $API_ORIGIN and add a secret header, ORIGIN_SECRET). Vercel leaves an unset ${VAR} as literal text, which would silently
// proxy to a broken address, so a build on Vercel refuses to start unless both variables are set sensibly.
// Runs as `prebuild`; does nothing outside a Vercel build (Vercel sets VERCEL=1 while it builds).
//
// Set in the Vercel project settings, per environment (the Preview scope gets the STAGING API and its own secret):
//   API_ORIGIN     https origin of the API, no path, no trailing slash, e.g. https://api.jobhot.example
//   ORIGIN_SECRET  at least 32 random characters (`openssl rand -hex 32`); the API accepts X-Forwarded-For only with this header (NEW-136)
import { pathToFileURL } from 'node:url';

const PRIVATE_HOST = /^(localhost|.*\.localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[.*\])/i;

export const isVercelBuild = (env) => env.VERCEL === '1';

/** Returns the list of problems (empty = fine). */
export const checkVercelProxy = (env) => {
    if (!isVercelBuild(env)) return [];

    const problems = [];
    const raw = (env.API_ORIGIN ?? '').trim();
    if (!raw) {
        problems.push('API_ORIGIN is not set. Set it to the https origin of the API (for Preview: the STAGING API).');
    } else {
        let url = null;
        try {
            url = new URL(raw);
        } catch {
            problems.push(`API_ORIGIN is not a valid URL (got "${raw}").`);
        }
        if (url) {
            if (url.protocol !== 'https:') problems.push(`API_ORIGIN must be https (got "${raw}").`);
            if (raw.endsWith('/') || url.pathname !== '/' || url.search || url.hash)
                problems.push(`API_ORIGIN must be an origin only, with no path, query or trailing slash (got "${raw}"); the route adds /api/... itself.`);
            if (url.username || url.password) problems.push('API_ORIGIN must not contain credentials.');
            if (PRIVATE_HOST.test(url.hostname)) problems.push(`API_ORIGIN points at a local or private address (${url.hostname}); Vercel cannot reach it.`);
        }
    }

    const secret = env.ORIGIN_SECRET ?? '';
    if (secret.length < 32) problems.push('ORIGIN_SECRET must be at least 32 characters (use `openssl rand -hex 32`); it proves to the API that a request came through the proxy.');
    return problems;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const problems = checkVercelProxy(process.env);
    if (problems.length > 0) {
        console.error('vercel-proxy-guard: this Vercel build cannot proxy the API correctly (VER-03):');
        for (const problem of problems) console.error(`  - ${problem}`);
        process.exit(1);
    }
    console.log(isVercelBuild(process.env) ? 'vercel-proxy-guard: API_ORIGIN and ORIGIN_SECRET look right.' : 'vercel-proxy-guard: not a Vercel build - nothing to check.');
}
