import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkMailAuth, checkRateLimit, checkSecurityHeaders, parseArgs } from './go05-check';

const lv = (results: any[], level: string) => results.filter((r: { level: any }) => r.level === level).map((r: { name: any }) => r.name);

// The real header set of deploy/Caddyfile, read from the file so this test breaks when the proxy config drifts from what GO-05 expects.
const caddy = readFileSync('deploy/Caddyfile', 'utf8');
const good = {
    'x-content-type-options': 'nosniff',
    'strict-transport-security': 'max-age=31536000',
    'content-security-policy': /import csp "([^"]+)"/.exec(caddy)![1].replace('{$CSP_CONNECT_SRC:}', ''),
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=()',
    'x-frame-options': 'DENY',
};

describe('GO-05 security headers', () => {
    it('the proxy configuration of this repository passes with no failure and no warning', () => {
        expect(lv(checkSecurityHeaders(good), 'FAIL')).toEqual([]);
        expect(lv(checkSecurityHeaders(good), 'WARN')).toEqual([]);
        for (const name of ['X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'Cross-Origin-Opener-Policy', 'X-Frame-Options']) expect(caddy).toContain(name);
    });
    it('fails a missing nosniff, a missing CSP, unsafe-inline scripts and a framable page', () => {
        expect(lv(checkSecurityHeaders({ ...good, 'x-content-type-options': undefined }), 'FAIL')).toContain('X-Content-Type-Options');
        expect(lv(checkSecurityHeaders({ ...good, 'content-security-policy': undefined }), 'FAIL')).toContain('Content-Security-Policy');
        expect(lv(checkSecurityHeaders({ ...good, 'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'" }), 'FAIL')).toContain(
            'Content-Security-Policy',
        );
        expect(lv(checkSecurityHeaders({ ...good, 'content-security-policy': "default-src 'self'; object-src 'none'", 'x-frame-options': undefined }), 'FAIL')).toContain('Content-Security-Policy');
    });
    it('warns for Report-Only CSP, no HSTS yet, and version-revealing headers', () => {
        const w = lv(
            checkSecurityHeaders({
                ...good,
                'content-security-policy': undefined,
                'content-security-policy-report-only': "default-src 'self'",
                'strict-transport-security': undefined,
                server: 'nginx/1.2',
                'x-powered-by': 'PHP',
            }),
            'WARN',
        );
        expect(w).toEqual(expect.arrayContaining(['Content-Security-Policy', 'Strict-Transport-Security', 'Server', 'X-Powered-By']));
    });
    it('API responses are only checked for nosniff and HSTS', () => {
        expect(checkSecurityHeaders({ 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=1' }, { isHtml: false }).every((r) => r.level === 'PASS')).toBe(true);
    });
});

describe('GO-05 rate limit probe', () => {
    it('passes when 429 comes at the configured request', () => {
        expect(lv(checkRateLimit([401, 401, 401, 429], { limit: 3 }), 'PASS')).toEqual(['rate limit']);
    });
    it('fails when there is never a 429 or a server error answers', () => {
        expect(lv(checkRateLimit(Array(40).fill(401)), 'FAIL')).toEqual(['rate limit']);
        expect(lv(checkRateLimit([401, 500]), 'FAIL')).toEqual(['rate limit']);
    });
    it('warns when 429 comes earlier than configured', () => {
        expect(lv(checkRateLimit([401, 429], { limit: 10 }), 'WARN')).toEqual(['rate limit']);
    });
});

const mail = (auth: string, extra = '') => `Delivered-To: me@gmail.com\r\n${auth}\r\nFrom: JobHot <no-reply@jobhot.example>\r\n${extra}Subject: Ma xac nhan\r\n\r\nbody`;
describe('GO-05 mail authentication', () => {
    const ok =
        'Authentication-Results: mx.google.com;\r\n       dkim=pass header.i=@jobhot.example header.s=s1 header.b=abc;\r\n       spf=pass smtp.mailfrom=no-reply@jobhot.example;\r\n       dmarc=pass (p=QUARANTINE) header.from=jobhot.example';
    it('passes a message with spf, dkim and dmarc pass and an aligned domain', () => {
        const r = checkMailAuth(mail(ok, 'DKIM-Signature: v=1; a=rsa-sha256; d=jobhot.example; s=s1;\r\n'), 'jobhot.example');
        expect(lv(r, 'FAIL')).toEqual([]);
        expect(lv(r, 'PASS')).toEqual(expect.arrayContaining(['SPF', 'DKIM', 'DMARC', 'From domain', 'DKIM alignment']));
    });
    it('fails each method that is not pass', () => {
        const r = checkMailAuth(mail(ok.replace('spf=pass', 'spf=softfail').replace('dkim=pass', 'dkim=none')), 'jobhot.example');
        expect(lv(r, 'FAIL')).toEqual(expect.arrayContaining(['SPF', 'DKIM']));
    });
    it('fails a message with no Authentication-Results or from another domain', () => {
        expect(lv(checkMailAuth('From: a@jobhot.example\r\n\r\nx', 'jobhot.example'), 'FAIL')).toContain('Authentication-Results');
        expect(lv(checkMailAuth(mail(ok).replace('no-reply@jobhot.example>', 'x@gmail.com>'), 'jobhot.example'), 'FAIL')).toContain('From domain');
    });
    it('fails a DKIM signature by a third-party domain', () => {
        const r = checkMailAuth(mail(ok.replace('header.i=@jobhot.example', 'header.d=mailer.example')), 'jobhot.example');
        expect(lv(r, 'FAIL')).toContain('DKIM alignment');
    });
});

describe('GO-05 arguments', () => {
    it('requires the right options per command', () => {
        expect(() => parseArgs(['headers'])).toThrow();
        expect(() => parseArgs(['mail', '--file', 'x.eml'])).toThrow();
        expect(parseArgs(['ratelimit', '--url', 'https://a.example', '--limit', '5']).limit).toBe('5');
        expect(() => parseArgs(['bogus'])).toThrow();
    });
});
