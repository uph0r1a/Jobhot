// DEP-04 / SEC-18: the Content-Security-Policy in deploy/Caddyfile only works if the built app fits it. This reads the policy from the Caddyfile and checks
// dist/ against it, so a change that would be blocked in a browser (an inline script, a style tag, a font from a CDN, a new external host) fails the build
// instead of showing up as a blank page in production.
//
//   node scripts/check-csp.ts [dist-folder]        (run after `npm run build`; also runs in CI and scripts/check.sh)
//
// It is a static check: it cannot see what a browser would do at run time (there is no browser in CI). The first deploy of a changed policy should therefore
// go out with CSP_REPORT_ONLY=1 and the browser console watched; see docs/domain-dns-tls-mail.md and the Caddyfile.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The policy string of `import csp "<policy>"` with the optional extra connect origins left empty. */
export const extractPolicy = (caddyfile: any) => {
    const match = /^\s*import csp "([^"\n]+)"/m.exec(caddyfile);
    if (!match) throw new Error('no `import csp "..."` line in the Caddyfile');
    return match[1].replace(/\{\$[A-Z_]+:[^}]*\}/g, '').replace(/\s+/g, ' ');
};

/** "script-src 'self'; img-src 'self' data:" -> Map { script-src => ["'self'"], img-src => ["'self'", 'data:'] } */
export const parsePolicy = (policy: any) => {
    const map = new Map();
    for (const part of policy
        .split(';')
        .map((p: any) => p.trim())
        .filter(Boolean)) {
        const [name, ...sources] = part.split(/\s+/);
        map.set(name.toLowerCase(), sources);
    }
    return map;
};

/** Rules the policy itself must satisfy. */
export const checkPolicy = (policy: any) => {
    const problems = [];
    const map = parsePolicy(policy);
    for (const [name, sources] of map) {
        if (sources.includes("'unsafe-inline'") || sources.includes("'unsafe-eval'")) problems.push(`${name} allows ${sources.find((s: any) => s.startsWith("'unsafe"))}`);
        if (['default-src', 'script-src', 'style-src', 'connect-src'].includes(name) && sources.some((s: any) => s === '*' || s === 'https:' || s === 'http:'))
            problems.push(`${name} allows every origin (${sources.join(' ')})`);
    }
    if (!map.has('default-src')) problems.push('no default-src');
    if (!map.has('script-src')) problems.push('no script-src');
    for (const [name, want] of [
        ['object-src', "'none'"],
        ['frame-ancestors', "'none'"],
    ])
        if (!(map.get(name) ?? []).includes(want)) problems.push(`${name} must be ${want}`);
    for (const name of ['base-uri', 'form-action']) if (!map.has(name)) problems.push(`no ${name}`);
    return problems;
};

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;

/** index.html: nothing the policy would block, nothing loaded from another origin. */
export const scanIndexHtml = (html: any) => {
    const problems = [];
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        const attrs = m[1];
        if (!/\bsrc\s*=/.test(attrs) && m[2].trim() !== '' && !/type\s*=\s*["']application\/(ld\+)?json["']/i.test(attrs)) problems.push('an inline <script> (script-src has no unsafe-inline)');
        const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
        if (src && EXTERNAL.test(src)) problems.push(`a script from another origin: ${src}`);
    }
    if (/<style\b/i.test(html)) problems.push('an inline <style> element (style-src has no unsafe-inline)');
    if (/\sstyle\s*=\s*["']/i.test(html)) problems.push('an inline style="..." attribute (style-src has no unsafe-inline)');
    if (/\son[a-z]+\s*=\s*["']/i.test(html)) problems.push('an inline event handler attribute (onclick=...)');
    if (/(?:href|src|action)\s*=\s*["']\s*javascript:/i.test(html)) problems.push('a javascript: URL');
    for (const m of html.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi))
        if (EXTERNAL.test(m[1]) && !/rel\s*=\s*["'](?:canonical|alternate|dns-prefetch|preconnect)["']/i.test(m[0])) problems.push(`a <link> to another origin: ${m[1]}`);
    return problems;
};

/** A stylesheet: no @import or url() reaching another origin (fonts and images must be same-origin or data:). */
export const scanCss = (css: any, name = 'css') => {
    const problems = [];
    for (const m of css.matchAll(/@import\s+(?:url\()?["']?([^"')\s;]+)/gi)) if (EXTERNAL.test(m[1])) problems.push(`${name}: @import from another origin: ${m[1]}`);
    for (const m of css.matchAll(/url\(\s*["']?([^"')]+)/gi)) if (EXTERNAL.test(m[1])) problems.push(`${name}: url() from another origin: ${m[1]}`);
    return problems;
};

// Host names that appear in the production bundle as text but are never fetched by the app: XML namespaces, links inside React's, the router's and the job editor's (ProseMirror) error messages, the `@context` of the job page's JSON-LD (UI-09: a vocabulary name inside a data block, never fetched), and the share links of a job page (FEAT-17: followed by the reader in a new tab, never loaded by the page).
export const TEXT_ONLY_HOSTS = new Set([
    'www.w3.org',
    'localhost',
    'reactjs.org',
    'react.dev',
    'reactrouter.com',
    'react.i18next.com', // FEAT-24: a help link inside a warning message
    'github.com',
    'www.google.com',
    'ungap.github.io',
    'schema.org',
    'prosemirror.net',
    'www.facebook.com',
    'www.linkedin.com',
    'chat.zalo.me',
]);

/** The hosts spelled out as http(s):// literals in a bundle. */
export const bundleHosts = (js: any) => new Set([...js.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase().replace(/\.$/, '')));

/** The host of the site's own address (VITE_SITE_URL), which canonical tags spell out in full; '' when unset or not a URL. */
const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).hostname : '');

/** Hosts in the bundle that nobody has looked at yet, and the Google Maps embed that the policy has to allow. */
export const checkBundle = (hosts: any, policy: any, js = '', siteUrl = '') => {
    const own = hostOf(siteUrl);
    const problems = [];
    for (const host of hosts)
        if (!TEXT_ONLY_HOSTS.has(host) && host !== own)
            problems.push(`the bundle names a new host, ${host}: if the page loads from it, add it to the CSP in deploy/Caddyfile, then to TEXT_ONLY_HOSTS here`);
    if (/https:\/\/www\.google\.com\/maps\//.test(js)) {
        const frame = parsePolicy(policy).get('frame-src') ?? [];
        if (!frame.some((s: any) => s.startsWith('https://www.google.com/maps'))) problems.push('the contact page embeds Google Maps but frame-src does not allow https://www.google.com/maps/');
    }
    return problems;
};

export const checkDist = (dist: any, policy: any, siteUrl = '') => {
    const problems = [];
    const index = join(dist, 'index.html');
    if (!existsSync(index)) return [`${index} not found: run \`npm run build\` first`];
    problems.push(...scanIndexHtml(readFileSync(index, 'utf8')));
    const assets = join(dist, 'assets');
    const files = existsSync(assets) ? readdirSync(assets) : [];
    let allJs = '';
    for (const file of files.filter((f) => f.endsWith('.css'))) problems.push(...scanCss(readFileSync(join(assets, file), 'utf8'), file));
    for (const file of files.filter((f) => f.endsWith('.js'))) allJs += readFileSync(join(assets, file), 'utf8') + '\n';
    problems.push(...checkBundle(bundleHosts(allJs), policy, allJs, siteUrl));
    return problems;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const dist = resolve(process.argv[2] ?? 'dist');
    let policy;
    try {
        policy = extractPolicy(readFileSync('deploy/Caddyfile', 'utf8'));
    } catch (error) {
        console.error(`check-csp: ${(error as Error).message}`);
        process.exit(1);
    }
    const problems = [...checkPolicy(policy), ...checkDist(dist, policy, process.env.VITE_SITE_URL?.trim() ?? '')];
    if (problems.length > 0) {
        console.error('check-csp: the build does not fit the Content-Security-Policy in deploy/Caddyfile:');
        for (const problem of problems) console.error(`  - ${problem}`);
        process.exit(1);
    }
    console.log(`check-csp: ${dist} fits the policy (${[...parsePolicy(policy).keys()].length} directives) - OK.`);
}
