// DEP-11: check a domain after DNS, TLS and mail have been set up - and again before HSTS is switched on.
//
//   node scripts/domain-check.mjs --domain jobhot.example --dkim-selector s1 [--expect-ip 203.0.113.10] [--mail-domain mail.jobhot.example] [--dns-server 1.1.1.1] [--skip-http]
//
// Prints one line per check (PASS / WARN / FAIL) and exits 1 when any check FAILs. WARNs are advice (for example a DMARC policy that is still
// "none"), not blockers. Needs only Node and a network; it reads public DNS and talks to the domain's own port 80 and 443. The checks
// themselves are pure functions (tested in domain-check.test.mjs); only the lookups at the bottom touch the network.
// What each check means, and the order to fix things in: docs/domain-dns-tls-mail.md.
import dns from 'node:dns/promises';
import https from 'node:https';
import http from 'node:http';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';

const pass = (name, detail = '') => ({ level: 'PASS', name, detail });
const warn = (name, detail) => ({ level: 'WARN', name, detail });
const fail = (name, detail) => ({ level: 'FAIL', name, detail });

/** `dns.resolveTxt` returns each record as chunks; a TXT record is the chunks joined without a separator. */
export const joinTxt = (records) => records.map((chunks) => (Array.isArray(chunks) ? chunks.join('') : String(chunks)));

const SPF_LOOKUP_MECHANISMS = /^[+\-~?]?(include:|a(:|\/|$)|mx(:|\/|$)|ptr(:|$)|exists:|redirect=)/i;

/** SPF (RFC 7208): exactly one record, an explicit end (`-all` best, `~all` accepted), at most 10 DNS-lookup mechanisms. */
export const checkSpf = (txtRecords) => {
    const records = txtRecords.filter((txt) => /^v=spf1(\s|$)/i.test(txt.trim()));
    if (records.length === 0) return [fail('SPF record', 'no TXT record starting with v=spf1 (mail from this domain will fail SPF)')];
    if (records.length > 1) return [fail('SPF record', `${records.length} SPF records; receivers treat that as a permanent error - merge them into one`)];
    const terms = records[0].trim().split(/\s+/).slice(1);
    const results = [];
    const all = terms.find((term) => /^[+\-~?]?all$/i.test(term));
    if (!all) results.push(fail('SPF record', 'no "all" at the end, so nothing says what to do with other senders'));
    else if (all.startsWith('+') || all.toLowerCase() === 'all') results.push(fail('SPF record', `"${all}" lets every server send as this domain`));
    else if (all === '?all') results.push(warn('SPF record', '"?all" is neutral: it protects nothing; use ~all, then -all'));
    else if (all === '~all') results.push(pass('SPF record', 'present, ends in ~all (soft fail); move to -all once DMARC reports are clean'));
    else results.push(pass('SPF record', 'present, ends in -all'));
    const lookups = terms.filter((term) => SPF_LOOKUP_MECHANISMS.test(term)).length;
    if (lookups > 10) results.push(fail('SPF lookups', `${lookups} DNS-lookup mechanisms in this record alone; the limit is 10 for the whole chain, over it SPF is a permanent error`));
    else if (lookups >= 8) results.push(warn('SPF lookups', `${lookups} of 10 allowed lookups are used by this record alone; the includes of the includes count too`));
    if (terms.some((term) => /^[+\-~?]?ptr(:|$)/i.test(term))) results.push(warn('SPF ptr', 'the ptr mechanism is slow and discouraged (RFC 7208); remove it'));
    return results;
};

const tags = (record) =>
    Object.fromEntries(
        record
            .split(';')
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => {
                const i = part.indexOf('=');
                return i < 0 ? [part, ''] : [part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim()];
            }),
    );

/** DMARC, looked up at `_dmarc.<domain>`: one record, a policy, and somewhere to send reports. */
export const checkDmarc = (txtRecords) => {
    const records = txtRecords.filter((txt) => /^v=DMARC1\s*;/i.test(txt.trim()) || /^v=DMARC1$/i.test(txt.trim()));
    if (records.length === 0) return [fail('DMARC record', 'no TXT record starting with v=DMARC1 at _dmarc.<domain>')];
    if (records.length > 1) return [fail('DMARC record', `${records.length} DMARC records; receivers ignore all of them - keep one`)];
    const t = tags(records[0]);
    const results = [];
    const policy = (t.p ?? '').toLowerCase();
    if (!['none', 'quarantine', 'reject'].includes(policy)) return [fail('DMARC record', 'p= is missing or not none/quarantine/reject')];
    if (policy === 'none') results.push(warn('DMARC policy', 'p=none only observes; fine for the first weeks, then move to quarantine and reject'));
    else results.push(pass('DMARC policy', `p=${policy}`));
    if (t.pct !== undefined && Number(t.pct) < 100 && policy !== 'none') results.push(warn('DMARC pct', `only ${t.pct}% of failing mail gets the policy; raise it to 100 when reports are clean`));
    if (!/^mailto:/i.test((t.rua ?? '').split(',')[0]?.trim() ?? '')) results.push(warn('DMARC reports', 'no rua=mailto: address, so nobody sees who sends mail as this domain'));
    else results.push(pass('DMARC reports', `rua=${t.rua}`));
    return results;
};

/** DKIM, looked up at `<selector>._domainkey.<domain>`: a record with a public key (an empty p= means the key was revoked). */
export const checkDkim = (selector, txtRecords) => {
    const name = `DKIM ${selector}`;
    const record = txtRecords.find((txt) => /(^|;)\s*p\s*=/i.test(txt));
    if (!record) return [fail(name, `no TXT record with a p= public key at ${selector}._domainkey (the provider gives the exact name and value)`)];
    const t = tags(record);
    const key = (t.p ?? '').replace(/\s+/g, '');
    if (key === '') return [fail(name, 'p= is empty: this key is revoked')];
    if ((t.k ?? 'rsa').toLowerCase() === 'rsa' && key.length < 300)
        return [warn(name, `the RSA key looks shorter than 2048 bits (${key.length} base64 characters); ask the provider for a 2048-bit key`)];
    return [pass(name, `public key published (${t.k ?? 'rsa'})`)];
};

/** CAA records say which certificate authorities may issue; none = anybody may, which is allowed but weaker. */
export const checkCaa = (records) => {
    if (records.length === 0) return [warn('CAA record', 'none: any certificate authority may issue for this domain; add one for the CA you use (Let\'s Encrypt: 0 issue "letsencrypt.org")')];
    const issuers = records.filter((r) => r.issue !== undefined).map((r) => String(r.issue).split(';')[0]?.trim());
    return [pass('CAA record', `issue: ${issuers.join(', ') || 'none listed'}`)];
};

/** The A/AAAA answers of the domain, optionally compared with the server address you expect. */
export const checkAddresses = (a, aaaa, expectIp) => {
    if (a.length === 0 && aaaa.length === 0) return [fail('A/AAAA record', 'the domain does not resolve; Caddy cannot get a certificate until it does')];
    const found = [...a, ...aaaa];
    const results = [pass('A/AAAA record', found.join(', '))];
    if (expectIp) results.push(found.includes(expectIp) ? pass('Points at the server', expectIp) : fail('Points at the server', `expected ${expectIp}, DNS says ${found.join(', ')}`));
    if (a.length > 0 && aaaa.length === 0) results.push(warn('AAAA record', 'IPv4 only; fine, but add AAAA if the server has an IPv6 address'));
    return results;
};

/** Strict-Transport-Security header value (or undefined) -> findings. `phase` is how far along the roll-out is. */
export const checkHsts = (header) => {
    if (header === undefined || header === '') return [warn('HSTS', 'not sent (expected until https is verified; set HSTS_VALUE in the proxy when it is)')];
    const t = Object.fromEntries(
        String(header)
            .split(';')
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => {
                const [k, v] = part.split('=');
                return [k.toLowerCase(), v ?? true];
            }),
    );
    const maxAge = Number(t['max-age']);
    if (!Number.isFinite(maxAge)) return [fail('HSTS', `no usable max-age in "${header}"`)];
    if (maxAge === 0) return [warn('HSTS', 'max-age=0 switches HSTS off for browsers that saw it')];
    const results = [];
    if (maxAge < 15552000) results.push(warn('HSTS', `max-age=${maxAge} (${Math.round((maxAge / 86400) * 10) / 10} days): still in the ramp-up; one year (31536000) is the usual target`));
    else results.push(pass('HSTS', `max-age=${maxAge}`));
    if (t.preload !== undefined) results.push(warn('HSTS preload', 'preload is close to irreversible (browsers ship the list); only use it on purpose'));
    return results;
};

/** A certificate summary { validTo: Date, names: string[] } -> findings. */
export const checkCertificate = (domain, cert, now = new Date()) => {
    const days = Math.floor((cert.validTo.getTime() - now.getTime()) / 86_400_000);
    const results = [];
    const covers = cert.names.some((name) => name === domain || (name.startsWith('*.') && domain.split('.').slice(1).join('.') === name.slice(2)));
    results.push(covers ? pass('Certificate names', `covers ${domain}`) : fail('Certificate names', `${domain} is not in ${cert.names.join(', ')}`));
    if (days < 0) results.push(fail('Certificate expiry', `expired ${-days} day(s) ago`));
    else if (days < 14) results.push(fail('Certificate expiry', `${days} day(s) left and Caddy has not renewed it: check the proxy log and that ports 80/443 reach it`));
    else if (days < 30) results.push(warn('Certificate expiry', `${days} day(s) left; renewal should already have happened`));
    else results.push(pass('Certificate expiry', `${days} day(s) left`));
    return results;
};

/** Plain http must answer with a redirect to https on the same host. */
export const checkHttpRedirect = (domain, status, location) => {
    if (status === undefined) return [warn('HTTP to HTTPS', 'port 80 did not answer (Caddy needs it for certificate issuance and the redirect)')];
    if (![301, 302, 307, 308].includes(status)) return [fail('HTTP to HTTPS', `http://${domain}/ answered ${status}, not a redirect`)];
    if (!/^https:\/\//i.test(location ?? '')) return [fail('HTTP to HTTPS', `redirects to ${location}, not to https`)];
    return [pass('HTTP to HTTPS', `${status} -> ${location}`)];
};

// ---------------------------------------------------------------------------------------------------------------- network

const attempt = async (fn, fallback) => {
    try {
        return await fn();
    } catch {
        return fallback;
    }
};

// "There is no such record" (ENODATA / ENOTFOUND) is an answer; a resolver that times out or refuses is not, and must not be reported as a missing record.
const NO_SUCH_RECORD = new Set(['ENODATA', 'ENOTFOUND']);
export const classifyDnsError = (code) => (NO_SUCH_RECORD.has(code) ? 'empty' : 'error');
const lookup = async (fn) => {
    try {
        return { records: await fn() };
    } catch (error) {
        return classifyDnsError(error.code) === 'empty' ? { records: [] } : { error: error.code ?? String(error.message) };
    }
};

const getCertificate = (domain) =>
    new Promise((resolve, reject) => {
        const socket = tls.connect({ host: domain, port: 443, servername: domain, rejectUnauthorized: true, timeout: 10000 }, () => {
            const peer = socket.getPeerCertificate();
            const names = (peer.subjectaltname ?? '')
                .split(',')
                .map((part) => part.trim().replace(/^DNS:/, ''))
                .filter(Boolean);
            socket.end();
            resolve({ validTo: new Date(peer.valid_to), names });
        });
        socket.on('error', reject);
        socket.on('timeout', () => {
            socket.destroy();
            reject(new Error('timed out'));
        });
    });

const getHead = (client, url) =>
    new Promise((resolve) => {
        const request = client.request(url, { method: 'HEAD', timeout: 10000 }, (response) => {
            resolve({ status: response.statusCode, headers: response.headers });
            response.resume();
        });
        request.on('error', () => resolve({}));
        request.on('timeout', () => {
            request.destroy();
            resolve({});
        });
        request.end();
    });

export const runChecks = async ({ domain, selectors = [], expectIp, mailDomain = domain, skipHttp = false }) => {
    const results = [];
    const unchecked = (name, code) => warn(name, `the DNS lookup failed (${code}), so this was not checked; try again or pick a resolver with --dns-server`);
    const run = async (name, fn, check) => {
        const answer = await lookup(fn);
        results.push(...(answer.error ? [unchecked(name, answer.error)] : check(answer.records)));
    };
    const [a, aaaa] = await Promise.all([lookup(() => dns.resolve4(domain)), lookup(() => dns.resolve6(domain))]);
    if (a.error && aaaa.error) results.push(unchecked('A/AAAA record', a.error));
    else results.push(...checkAddresses(a.records ?? [], aaaa.records ?? [], expectIp));
    await run('CAA record', () => dns.resolveCaa(domain), checkCaa);
    await run(
        'SPF record',
        () => dns.resolveTxt(mailDomain),
        (records) => checkSpf(joinTxt(records)),
    );
    await run(
        'DMARC record',
        () => dns.resolveTxt(`_dmarc.${mailDomain}`),
        (records) => checkDmarc(joinTxt(records)),
    );
    if (selectors.length === 0) results.push(warn('DKIM', 'no --dkim-selector given, so the signing key was not checked'));
    for (const selector of selectors)
        await run(
            `DKIM ${selector}`,
            () => dns.resolveTxt(`${selector}._domainkey.${mailDomain}`),
            (records) => checkDkim(selector, joinTxt(records)),
        );
    if (!skipHttp) {
        const cert = await attempt(() => getCertificate(domain), null);
        if (!cert) results.push(fail('TLS certificate', `could not complete a verified TLS handshake with ${domain}:443 (no certificate yet, wrong name, expired or untrusted)`));
        else results.push(...checkCertificate(domain, cert));
        const plain = await getHead(http, `http://${domain}/`);
        results.push(...checkHttpRedirect(domain, plain.status, plain.headers?.location));
        const secure = await getHead(https, `https://${domain}/`);
        if (secure.status === undefined) results.push(fail('HTTPS site', `https://${domain}/ did not answer`));
        else {
            results.push(secure.status < 400 ? pass('HTTPS site', `answers ${secure.status}`) : fail('HTTPS site', `answers ${secure.status}`));
            results.push(...checkHsts(secure.headers['strict-transport-security']));
        }
    }
    return results;
};

export const parseArgs = (argv) => {
    const options = { selectors: [], dnsServers: [], skipHttp: false };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        const value = () => {
            const next = argv[i + 1];
            if (next === undefined || next.startsWith('--')) throw new Error(`${arg} needs a value`);
            i += 1;
            return next;
        };
        if (arg === '--domain') options.domain = value().toLowerCase();
        else if (arg === '--dkim-selector') options.selectors.push(value());
        else if (arg === '--expect-ip') options.expectIp = value();
        else if (arg === '--mail-domain') options.mailDomain = value().toLowerCase();
        else if (arg === '--dns-server') options.dnsServers.push(value());
        else if (arg === '--skip-http') options.skipHttp = true;
        else throw new Error(`unknown option ${arg}`);
    }
    if (!options.domain || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(options.domain) || !options.domain.includes('.'))
        throw new Error('--domain <name> is required, for example --domain jobhot.example');
    return options;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    let options;
    try {
        options = parseArgs(process.argv.slice(2));
    } catch (error) {
        console.error(
            `domain-check: ${error.message}\nusage: node scripts/domain-check.mjs --domain <name> [--dkim-selector <s>]... [--expect-ip <ip>] [--mail-domain <name>] [--dns-server <ip>]... [--skip-http]`,
        );
        process.exit(2);
    }
    if (options.dnsServers.length > 0) dns.setServers(options.dnsServers);
    const results = await runChecks(options);
    for (const { level, name, detail } of results) console.log(`${level.padEnd(4)}  ${name}${detail ? ` - ${detail}` : ''}`);
    const failures = results.filter((r) => r.level === 'FAIL').length;
    const warnings = results.filter((r) => r.level === 'WARN').length;
    console.log(`\n${failures} failure(s), ${warnings} warning(s)`);
    process.exit(failures > 0 ? 1 : 0);
}
