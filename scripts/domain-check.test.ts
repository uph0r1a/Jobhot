import { describe, expect, it } from 'vitest';
import { checkAddresses, classifyDnsError, checkCaa, checkCertificate, checkDkim, checkDmarc, checkHsts, checkHttpRedirect, checkSpf, joinTxt, parseArgs } from './domain-check';

const levels = (results: any[]) => results.map((r: { level: any }) => r.level);
const names = (results: any[], level: string) => results.filter((r: { level: any }) => r.level === level).map((r: { name: any }) => r.name);

describe('domain check: SPF', () => {
    it('accepts one record that ends in -all', () => {
        expect(levels(checkSpf(['v=spf1 include:_spf.mailer.example -all']))).toEqual(['PASS']);
    });
    it('accepts ~all but says to tighten it', () => {
        const [result] = checkSpf(['v=spf1 include:_spf.mailer.example ~all']);
        expect(result.level).toBe('PASS');
        expect(result.detail).toContain('-all');
    });
    it('fails when there is no record, two records, no all, or +all / bare all', () => {
        expect(levels(checkSpf(['google-site-verification=abc']))).toEqual(['FAIL']);
        expect(checkSpf(['v=spf1 -all', 'v=spf1 include:x.example -all'])[0].detail).toContain('2 SPF records');
        expect(levels(checkSpf(['v=spf1 include:x.example']))).toEqual(['FAIL']);
        expect(levels(checkSpf(['v=spf1 +all']))).toEqual(['FAIL']);
        expect(levels(checkSpf(['v=spf1 all']))).toEqual(['FAIL']);
    });
    it('warns on ?all and ptr, and counts DNS lookups', () => {
        expect(levels(checkSpf(['v=spf1 ?all']))).toEqual(['WARN']);
        expect(names(checkSpf(['v=spf1 ptr -all']), 'WARN')).toEqual(['SPF ptr']);
        const many = `v=spf1 ${Array.from({ length: 11 }, (_, i) => `include:s${i}.example`).join(' ')} -all`;
        expect(names(checkSpf([many]), 'FAIL')).toEqual(['SPF lookups']);
        const close = `v=spf1 ${Array.from({ length: 8 }, (_, i) => `include:s${i}.example`).join(' ')} -all`;
        expect(names(checkSpf([close]), 'WARN')).toEqual(['SPF lookups']);
        expect(names(checkSpf(['v=spf1 ip4:203.0.113.5 -all']), 'WARN')).toEqual([]);
    });
    it('joins the chunks of a long TXT record', () => {
        expect(joinTxt([['v=spf1 include:a.example ', '-all']])).toEqual(['v=spf1 include:a.example -all']);
    });
});

describe('domain check: DMARC', () => {
    it('passes quarantine/reject with a report address', () => {
        expect(levels(checkDmarc(['v=DMARC1; p=reject; rua=mailto:dmarc@jobhot.example']))).toEqual(['PASS', 'PASS']);
    });
    it('warns while the policy is none, and when reports or pct are missing', () => {
        expect(names(checkDmarc(['v=DMARC1; p=none; rua=mailto:d@jobhot.example']), 'WARN')).toEqual(['DMARC policy']);
        expect(names(checkDmarc(['v=DMARC1; p=quarantine']), 'WARN')).toEqual(['DMARC reports']);
        expect(names(checkDmarc(['v=DMARC1; p=quarantine; pct=25; rua=mailto:d@jobhot.example']), 'WARN')).toEqual(['DMARC pct']);
    });
    it('fails with no record, two records or no valid policy', () => {
        expect(levels(checkDmarc([]))).toEqual(['FAIL']);
        expect(levels(checkDmarc(['v=DMARC1; p=none', 'v=DMARC1; p=reject']))).toEqual(['FAIL']);
        expect(levels(checkDmarc(['v=DMARC1; rua=mailto:d@jobhot.example']))).toEqual(['FAIL']);
        expect(levels(checkDmarc(['v=DMARC1; p=allow']))).toEqual(['FAIL']);
    });
});

describe('domain check: DKIM', () => {
    const key2048 = 'A'.repeat(392);
    it('passes with a published 2048-bit key', () => {
        expect(levels(checkDkim('s1', [`v=DKIM1; k=rsa; p=${key2048}`]))).toEqual(['PASS']);
    });
    it('warns about a short RSA key and accepts an ed25519 key', () => {
        expect(levels(checkDkim('s1', [`v=DKIM1; k=rsa; p=${'A'.repeat(216)}`]))).toEqual(['WARN']);
        expect(levels(checkDkim('s1', [`v=DKIM1; k=ed25519; p=${'A'.repeat(44)}`]))).toEqual(['PASS']);
    });
    it('fails with no record or a revoked (empty) key', () => {
        expect(levels(checkDkim('s1', []))).toEqual(['FAIL']);
        expect(checkDkim('s1', ['v=DKIM1; k=rsa; p='])[0].detail).toContain('revoked');
    });
});

describe('domain check: addresses, CAA, redirect', () => {
    it('fails when the domain does not resolve or points elsewhere', () => {
        expect(levels(checkAddresses([], [], undefined))).toEqual(['FAIL']);
        expect(levels(checkAddresses(['203.0.113.9'], [], '203.0.113.10'))).toEqual(['PASS', 'FAIL', 'WARN']);
        expect(levels(checkAddresses(['203.0.113.10'], ['2001:db8::10'], '203.0.113.10'))).toEqual(['PASS', 'PASS']);
    });
    it('advises a CAA record', () => {
        expect(levels(checkCaa([]))).toEqual(['WARN']);
        expect(checkCaa([{ critical: 0, issue: 'letsencrypt.org' }])[0].detail).toContain('letsencrypt.org');
    });
    it('wants a redirect from http to https on port 80', () => {
        expect(levels(checkHttpRedirect('jobhot.example', 308, 'https://jobhot.example/'))).toEqual(['PASS']);
        expect(levels(checkHttpRedirect('jobhot.example', 200, undefined))).toEqual(['FAIL']);
        expect(levels(checkHttpRedirect('jobhot.example', 301, 'http://jobhot.example/'))).toEqual(['FAIL']);
        expect(levels(checkHttpRedirect('jobhot.example', undefined, undefined))).toEqual(['WARN']);
    });
});

describe('domain check: certificate', () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const cert = (days: number, namesList = ['jobhot.example']) => ({ validTo: new Date(now.getTime() + days * 86_400_000), names: namesList });
    it('passes a healthy certificate', () => {
        expect(levels(checkCertificate('jobhot.example', cert(60), now))).toEqual(['PASS', 'PASS']);
    });
    it('fails an expired, nearly expired or wrong-name certificate; warns when renewal is late', () => {
        expect(names(checkCertificate('jobhot.example', cert(-2), now), 'FAIL')).toEqual(['Certificate expiry']);
        expect(names(checkCertificate('jobhot.example', cert(5), now), 'FAIL')).toEqual(['Certificate expiry']);
        expect(names(checkCertificate('jobhot.example', cert(20), now), 'WARN')).toEqual(['Certificate expiry']);
        expect(names(checkCertificate('jobhot.example', cert(60, ['other.example']), now), 'FAIL')).toEqual(['Certificate names']);
    });
    it('matches a wildcard only for one label', () => {
        expect(names(checkCertificate('www.jobhot.example', cert(60, ['*.jobhot.example']), now), 'PASS')).toContain('Certificate names');
        expect(names(checkCertificate('a.b.jobhot.example', cert(60, ['*.jobhot.example']), now), 'FAIL')).toContain('Certificate names');
    });
});

describe('domain check: HSTS', () => {
    it('is only advice while it is off', () => {
        expect(levels(checkHsts(undefined))).toEqual(['WARN']);
    });
    it('reports the ramp-up and the target', () => {
        expect(checkHsts('max-age=300')[0].detail).toContain('ramp-up');
        expect(levels(checkHsts('max-age=31536000'))).toEqual(['PASS']);
        expect(levels(checkHsts('max-age=31536000; includeSubDomains'))).toEqual(['PASS']);
    });
    it('warns about preload and max-age=0, fails an unusable value', () => {
        expect(names(checkHsts('max-age=31536000; includeSubDomains; preload'), 'WARN')).toEqual(['HSTS preload']);
        expect(levels(checkHsts('max-age=0'))).toEqual(['WARN']);
        expect(levels(checkHsts('includeSubDomains'))).toEqual(['FAIL']);
    });
});

describe('domain check: arguments', () => {
    it('reads the options', () => {
        expect(parseArgs(['--domain', 'JobHot.example', '--dkim-selector', 's1', '--dkim-selector', 's2', '--expect-ip', '203.0.113.10', '--dns-server', '1.1.1.1', '--skip-http'])).toEqual({
            domain: 'jobhot.example',
            selectors: ['s1', 's2'],
            dnsServers: ['1.1.1.1'],
            expectIp: '203.0.113.10',
            skipHttp: true,
        });
    });
    it('refuses a missing or odd domain and unknown options', () => {
        expect(() => parseArgs([])).toThrow('--domain');
        expect(() => parseArgs(['--domain', 'localhost'])).toThrow('--domain');
        expect(() => parseArgs(['--domain', 'a b.example'])).toThrow('--domain');
        expect(() => parseArgs(['--domain', 'jobhot.example', '--bogus'])).toThrow('unknown option');
        expect(() => parseArgs(['--domain'])).toThrow('needs a value');
    });
});

describe('domain check: DNS errors', () => {
    it('treats "no such record" as an answer and everything else as a failed lookup', () => {
        expect(classifyDnsError('ENODATA')).toBe('empty');
        expect(classifyDnsError('ENOTFOUND')).toBe('empty');
        for (const code of ['ETIMEOUT', 'ESERVFAIL', 'ECONNREFUSED', 'EREFUSED', undefined]) expect(classifyDnsError(code), String(code)).toBe('error');
    });
});
