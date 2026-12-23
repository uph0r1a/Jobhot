// VER-02: when the front end (example.com) and the API (api.example.com) are different origins, the browser still sends SameSite cookies
// between them only if both are on the SAME SITE. A site is the registrable domain, so example.com and api.example.com are one site, but
// jobhot.vercel.app and api.example.com are not (vercel.app is on the public suffix list, so every *.vercel.app name is its own site).
// This guard fails a production build whose API URL would be cross-site, instead of letting sign-in break in the browser.
//
// Runs as `prebuild`. Does nothing when the API URLs are relative (same origin or the Vercel /api proxy, VER-03), or in a preview build
// (previews live on *.vercel.app and use the staging API; scripts/preview-guard.ts covers them).
//
// Settings (host environment variables, none is a secret):
//   SITE_URL      https origin of the public front end, e.g. https://example.com (required on Vercel production builds that use an absolute API URL)
//   SITE_DOMAIN   optional: the registrable domain both hosts share, when the site is on a subdomain, e.g. SITE_URL=https://app.example.com and
//                 SITE_DOMAIN=example.com. Defaults to the SITE_URL host without a leading "www."
//   ALLOW_CROSS_SITE_API=1   accept a cross-site API on purpose (cookies will not be usable; the bearer-token flow still works today)
import { pathToFileURL } from 'node:url';
import { isPreviewBuild } from './preview-guard.ts';

// Hosts where every customer gets a subdomain that is a separate site (public-suffix-list entries). Not exhaustive: a hint, not the list itself.
const SHARED_SUFFIXES = [
    'vercel.app',
    'netlify.app',
    'pages.dev',
    'github.io',
    'onrender.com',
    'herokuapp.com',
    'web.app',
    'firebaseapp.com',
    'fly.dev',
    'workers.dev',
    'azurewebsites.net',
    'cloudfront.net',
    'appspot.com',
];

const parse = (value: any) => {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
    } catch {
        return null;
    }
};

const isWithin = (host: any, domain: any) => host === domain || host.endsWith(`.${domain}`);

/** Returns the list of problems (empty = fine). */
export const checkSameSite = (env: any) => {
    if (isPreviewBuild(env)) return [];

    const apis = ['VITE_API_BASE']
        .map((name) => [name, (env[name] ?? '').trim()])
        .filter(([, value]) => value !== '')
        .map(([name, value]) => [name, value, parse(value)])
        .filter(([, , url]) => url !== null);
    if (apis.length === 0) return [];

    const siteRaw = (env.SITE_URL ?? '').trim();
    if (!siteRaw) {
        return env.VERCEL_ENV === 'production' ? ['SITE_URL is not set. Set it to the public https origin of the front end (e.g. https://example.com) so the API host can be checked against it.'] : [];
    }

    const problems = [];
    const site = parse(siteRaw);
    if (!site || site.protocol !== 'https:' || site.pathname !== '/' || site.search || site.hash) {
        return [`SITE_URL must be an https origin with no path (got "${siteRaw}").`];
    }
    const siteHost = site.hostname.toLowerCase();
    const domain = (env.SITE_DOMAIN ?? '').trim().toLowerCase() || siteHost.replace(/^www\./, '');

    if (!domain.includes('.')) problems.push(`SITE_DOMAIN "${domain}" is not a registrable domain.`);
    if (SHARED_SUFFIXES.includes(domain)) problems.push(`SITE_DOMAIN "${domain}" is a shared hosting suffix: every subdomain of it is a different site. Use your own domain.`);
    if (!isWithin(siteHost, domain)) problems.push(`SITE_URL host "${siteHost}" is not inside SITE_DOMAIN "${domain}".`);

    for (const [name, value, url] of apis) {
        const host = url.hostname.toLowerCase();
        if (url.protocol !== 'https:') problems.push(`${name} must be https (got "${value}"); Secure cookies and mixed-content rules need it.`);
        if (env.ALLOW_CROSS_SITE_API !== '1' && !isWithin(host, domain)) {
            problems.push(
                `${name} host "${host}" is not on the same site as "${domain}". Cookies between them would be cross-site and may be blocked. Put the API under ${domain} (e.g. api.${domain}), proxy it (docs/vercel-api-proxy.md), or set ALLOW_CROSS_SITE_API=1 on purpose.`,
            );
        }
    }
    return problems;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const problems = checkSameSite(process.env);
    if (problems.length > 0) {
        console.error('site-guard: the API would not be on the same site as the front end (VER-02):');
        for (const problem of problems) console.error(`  - ${problem}`);
        process.exit(1);
    }
    console.log('site-guard: API host and front-end host are on the same site (or nothing to check).');
}
