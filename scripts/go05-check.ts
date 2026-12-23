// GO-05 (SEC-06): the live-site half of "HTTPS, security headers, SPF/DKIM/DMARC, rate limits verified".
//
//   node scripts/go05-check.ts headers --url https://staging.jobhot.example
//   node scripts/go05-check.ts ratelimit --url https://staging.jobhot.example [--limit 10] [--max 40]
//   node scripts/go05-check.ts mail --file received-reset-mail.eml --from-domain jobhot.example
//
// headers    fetches the page and the API over https and grades the response headers (the same things an external scan looks at).
// ratelimit  sends wrong-password sign-ins for an address that does not exist, until the API answers 429 (expects it within --max requests, default 40;
//            --limit is the configured RateLimiting__AuthPermitsPerMinute, default 10, and the 429 must not come earlier than that). It never touches a real account.
//            Run it against STAGING only: it will lock your own address out of sign-in for a minute.
// mail       reads a raw e-mail (Gmail: "Show original"; Outlook: "View message source") that the site's password-reset mail produced, and checks the
//            receiving server's Authentication-Results header: spf=pass, dkim=pass, dmarc=pass, and that the DKIM and SPF domains line up with From.
// DNS records, certificate and HSTS ramp are scripts/domain-check.ts (DEP-11). The external scans and the real mail test are in docs/runbook-go-05.md.
// The grading functions are pure and tested in go05-check.test.ts.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const pass = (name: any, detail = '') => ({ level: 'PASS', name, detail });
const warn = (name: any, detail: any) => ({ level: 'WARN', name, detail });
const fail = (name: any, detail: any) => ({ level: 'FAIL', name, detail });

/** `headers` is a lower-cased header map (Node's `response.headers`). `isHtml` = the shell, where framing and CSP matter most. */
export const checkSecurityHeaders = (headers: any, { https = true, isHtml = true } = {}) => {
    const out = [];
    const h = (name: any) => headers[name];
    if (h('x-content-type-options')?.toLowerCase() === 'nosniff') out.push(pass('X-Content-Type-Options'));
    else out.push(fail('X-Content-Type-Options', 'must be nosniff'));

    if (https) {
        const hsts = h('strict-transport-security');
        if (!hsts) out.push(warn('Strict-Transport-Security', 'not sent: expected only until https is verified (DEP-11 ramp), then it must be on'));
        else if (!/max-age=\d+/.test(hsts)) out.push(fail('Strict-Transport-Security', `no max-age in "${hsts}"`));
        else out.push(pass('Strict-Transport-Security', hsts));
    }
    if (!isHtml) return out;

    const csp = h('content-security-policy');
    const reportOnly = h('content-security-policy-report-only');
    if (!csp && reportOnly) out.push(warn('Content-Security-Policy', 'only Report-Only is sent: switch to enforcing (leave CSP_REPORT_ONLY empty) once the reports are clean'));
    else if (!csp) out.push(fail('Content-Security-Policy', 'missing'));
    else {
        const problems = [];
        if (/script-src[^;]*'unsafe-inline'/.test(csp) || /script-src[^;]*'unsafe-eval'/.test(csp)) problems.push("script-src allows 'unsafe-inline' or 'unsafe-eval'");
        if (!/(^|;\s*)default-src\s/.test(csp)) problems.push('no default-src');
        if (!/frame-ancestors\s+('none'|'self')/.test(csp) && !/^(deny|sameorigin)$/i.test(h('x-frame-options') ?? '')) problems.push('pages can be framed (no frame-ancestors or X-Frame-Options)');
        if (!/object-src\s+'none'/.test(csp)) problems.push("object-src is not 'none'");
        out.push(problems.length ? fail('Content-Security-Policy', problems.join('; ')) : pass('Content-Security-Policy'));
    }
    out.push(h('referrer-policy') ? pass('Referrer-Policy', h('referrer-policy')) : fail('Referrer-Policy', 'missing'));
    out.push(h('permissions-policy') ? pass('Permissions-Policy') : warn('Permissions-Policy', 'missing'));
    out.push(/^(deny|sameorigin)$/i.test(h('x-frame-options') ?? '') ? pass('X-Frame-Options') : warn('X-Frame-Options', 'missing (frame-ancestors covers modern browsers)'));
    if (h('server') && /\d/.test(h('server'))) out.push(warn('Server', `reveals a version: "${h('server')}"`));
    if (h('x-powered-by')) out.push(warn('X-Powered-By', `reveals the stack: "${h('x-powered-by')}"`));
    return out;
};

/** `statuses` = the response status of each wrong-password request, in order. */
export const checkRateLimit = (statuses: any, { limit = 10, max = 40 } = {}) => {
    const first = statuses.findIndex((s: any) => s === 429);
    if (statuses.some((s: any) => s >= 500)) return [fail('rate limit', `a 5xx answer (${statuses.find((s: any) => s >= 500)}) while probing: the API is unhealthy, not limiting`)];
    if (first === -1) return [fail('rate limit', `no 429 in ${statuses.length} wrong sign-ins: sign-in is not limited (SEC-06)`)];
    if (first + 1 > max) return [fail('rate limit', `first 429 only at request ${first + 1} (expected within ${max})`)];
    if (first < limit - 1)
        return [
            warn('rate limit', `429 at request ${first + 1}, before the configured ${limit} per minute: another limit (the proxy's, DEP-18) may be stricter, or other traffic shares this address`),
        ];
    return [pass('rate limit', `429 at request ${first + 1} (configured ${limit} per minute)`)];
};

const unfold = (raw: any) => raw.replace(/\r?\n[ \t]+/g, ' ');
const headerOf = (raw: any, name: any) => new RegExp(`^${name}:[ \\t]*(.*)$`, 'im').exec(unfold(raw.split(/\r?\n\r?\n/)[0]))?.[1]?.trim();

export const checkMailAuth = (raw: any, fromDomain: any) => {
    const out = [];
    const header = raw.split(/\r?\n\r?\n/)[0];
    const results = [...unfold(header).matchAll(/^Authentication-Results:[ \t]*(.*)$/gim)].map((m) => m[1]);
    const from = headerOf(raw, 'From') ?? '';
    const fromHost = /@([A-Za-z0-9.-]+)>?\s*$/.exec(from)?.[1]?.toLowerCase();
    if (!fromHost) return [fail('From header', 'not found or has no address')];
    if (fromHost !== fromDomain.toLowerCase() && !fromHost.endsWith(`.${fromDomain.toLowerCase()}`))
        out.push(fail('From domain', `${fromHost} is not on ${fromDomain}: a dedicated sender on your own domain is required (NEW-07)`));
    else out.push(pass('From domain', fromHost));
    if (results.length === 0)
        return [
            ...out,
            fail(
                'Authentication-Results',
                'absent: this is not a message as received by a mail server that checks SPF/DKIM/DMARC (open the copy in the INBOX of Gmail/Outlook, not a copy kept in your outbox)',
            ),
        ];
    const joined = results.join(' ; ');
    for (const method of ['spf', 'dkim', 'dmarc']) {
        const verdict = new RegExp(`\\b${method}=(\\w+)`, 'i').exec(joined)?.[1]?.toLowerCase();
        if (verdict === 'pass') out.push(pass(method.toUpperCase(), 'pass'));
        else out.push(fail(method.toUpperCase(), verdict ? `${verdict}` : 'no verdict in Authentication-Results'));
    }
    const dkimDomain = /\bheader\.d=([A-Za-z0-9.-]+)/i.exec(joined)?.[1]?.toLowerCase() ?? /^DKIM-Signature:.*?\bd=([A-Za-z0-9.-]+)/ims.exec(unfold(header))?.[1]?.toLowerCase();
    if (dkimDomain) {
        const aligned = fromHost === dkimDomain || fromHost.endsWith(`.${dkimDomain}`) || dkimDomain.endsWith(`.${fromDomain.toLowerCase()}`) || dkimDomain === fromDomain.toLowerCase();
        out.push(aligned ? pass('DKIM alignment', `d=${dkimDomain}`) : fail('DKIM alignment', `signed by ${dkimDomain}, not by the From domain: DMARC can only pass through SPF`));
    }
    return out;
};

const fetchHeaders = async (url: any) => {
    const response = await fetch(url, { redirect: 'manual', headers: { Accept: 'text/html' } });
    return { status: response.status, headers: Object.fromEntries([...(response.headers as unknown as Iterable<[string, string]>)].map(([k, v]) => [k.toLowerCase(), v])) };
};

export const parseArgs = (argv: any) => {
    const [command, ...rest] = argv;
    const options: Record<string, any> = { command };
    for (let i = 0; i < rest.length; i += 2) {
        const key = rest[i]?.replace(/^--/, '');
        if (!key || rest[i + 1] === undefined) throw new Error(`missing value for ${rest[i]}`);
        options[key] = rest[i + 1];
    }
    if (!['headers', 'ratelimit', 'mail'].includes(command)) throw new Error('first argument must be headers, ratelimit or mail');
    if (command !== 'mail' && !/^https?:\/\//.test(options.url ?? '')) throw new Error('--url https://... is required');
    if (command === 'mail' && (!options.file || !options['from-domain'])) throw new Error('--file and --from-domain are required');
    return options;
};

const main = async () => {
    let options;
    try {
        options = parseArgs(process.argv.slice(2));
    } catch (error) {
        console.error(`go05-check: ${(error as Error).message}\nusage: see the header of scripts/go05-check.ts`);
        process.exit(2);
    }
    let results = [];
    if (options.command === 'headers') {
        const base = options.url.replace(/\/+$/, '');
        const page = await fetchHeaders(`${base}/`);
        if (page.status !== 200) results.push(fail('GET /', `status ${page.status}`));
        results.push(...checkSecurityHeaders(page.headers, { https: base.startsWith('https://') }));
        const api = await fetchHeaders(`${base}/api/v1/jobs`);
        results.push(...checkSecurityHeaders(api.headers, { https: base.startsWith('https://'), isHtml: false }).map((r) => ({ ...r, name: `API ${r.name}` })));
        if (base.startsWith('https://')) {
            const plain = await fetch(`http://${new URL(base).host}/`, { redirect: 'manual' }).catch(() => null);
            if (plain && [301, 308].includes(plain.status) && (plain.headers.get('location') ?? '').startsWith('https://')) results.push(pass('http -> https redirect'));
            else if (plain) results.push(fail('http -> https redirect', `status ${plain.status}`));
        }
    } else if (options.command === 'ratelimit') {
        const limit = Number(options.limit ?? 10);
        const max = Number(options.max ?? 40);
        const statuses = [];
        for (let i = 0; i < max; i += 1) {
            const response = await fetch(`${options.url.replace(/\/+$/, '')}/api/v1/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: 'go05-probe-nobody@invalid.example', password: 'wrong-password-1' }),
            });
            statuses.push(response.status);
            if (response.status === 429 || response.status >= 500) break;
        }
        results = checkRateLimit(statuses, { limit, max });
    } else {
        results = checkMailAuth(readFileSync(options.file, 'utf8'), options['from-domain']);
    }
    for (const { level, name, detail } of results) console.log(`${level.padEnd(4)}  ${name}${detail ? ` - ${detail}` : ''}`);
    const failures = results.filter((r) => r.level === 'FAIL').length;
    console.log(`\n${failures} failure(s), ${results.filter((r) => r.level === 'WARN').length} warning(s)`);
    process.exit(failures > 0 ? 1 : 0);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
