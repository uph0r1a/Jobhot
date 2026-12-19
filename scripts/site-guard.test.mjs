import { describe, expect, it } from 'vitest';
import { checkSameSite } from './site-guard.mjs';

const split = { SITE_URL: 'https://example.com', VITE_API_BASE: 'https://api.example.com/api/v1' };

describe('site guard (VER-02)', () => {
    it('accepts the API on a subdomain of the site, in several shapes', () => {
        expect(checkSameSite(split)).toEqual([]);
        expect(checkSameSite({ ...split, SITE_URL: 'https://www.example.com' })).toEqual([]);
        expect(checkSameSite({ ...split, SITE_URL: 'https://app.example.com', SITE_DOMAIN: 'example.com' })).toEqual([]);
        expect(checkSameSite({ ...split, SITE_URL: 'https://example.com', VITE_API_BASE: 'https://example.com/server/index.php' })).toEqual([]);
        expect(checkSameSite({ ...split, SITE_URL: 'https://EXAMPLE.com', VITE_API_BASE: 'https://API.Example.com/x' })).toEqual([]);
    });

    it('has nothing to check when the API is reached by relative paths (same origin or the Vercel proxy)', () => {
        expect(checkSameSite({ SITE_URL: 'https://example.com' })).toEqual([]);
        expect(checkSameSite({ SITE_URL: 'https://example.com', VITE_API_BASE: '/api/v1' })).toEqual([]);
        expect(checkSameSite({ VERCEL_ENV: 'production', VITE_API_BASE: '/api/v1' })).toEqual([]);
    });

    it('rejects an API on another site', () => {
        const problems = checkSameSite({ ...split, VITE_API_BASE: 'https://api.other.com/api/v1' });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('not on the same site');
    });

    it('does not accept a look-alike host (suffix match must be on a dot boundary)', () => {
        expect(checkSameSite({ ...split, VITE_API_BASE: 'https://api.notexample.com/x' }).join(' ')).toContain('not on the same site');
        expect(checkSameSite({ ...split, VITE_API_BASE: 'https://example.com.evil.test/x' }).join(' ')).toContain('not on the same site');
    });

    it('treats a *.vercel.app front end as its own site, so a custom-domain API is cross-site', () => {
        const problems = checkSameSite({ ...split, SITE_URL: 'https://jobhot.vercel.app' });
        expect(problems.join(' ')).toContain('not on the same site');
        expect(checkSameSite({ ...split, SITE_DOMAIN: 'vercel.app', SITE_URL: 'https://jobhot.vercel.app' }).join(' ')).toContain('shared hosting suffix');
    });

    it('requires https for the API and for SITE_URL, and an origin without a path', () => {
        expect(checkSameSite({ ...split, VITE_API_BASE: 'http://api.example.com/x' }).join(' ')).toContain('must be https');
        expect(checkSameSite({ ...split, SITE_URL: 'http://example.com' })[0]).toContain('SITE_URL must be an https origin');
        expect(checkSameSite({ ...split, SITE_URL: 'https://example.com/app' })[0]).toContain('SITE_URL must be an https origin');
        expect(checkSameSite({ ...split, SITE_URL: 'nonsense' })[0]).toContain('SITE_URL must be an https origin');
    });

    it('rejects a SITE_DOMAIN that does not contain the site host or has no dot', () => {
        expect(checkSameSite({ ...split, SITE_DOMAIN: 'other.com' }).join(' ')).toContain('not inside SITE_DOMAIN');
        expect(checkSameSite({ ...split, SITE_DOMAIN: 'com' }).join(' ')).toContain('not a registrable domain');
    });

    it('needs SITE_URL on a Vercel production build with an absolute API, but not locally', () => {
        const noSite = { VITE_API_BASE: split.VITE_API_BASE };
        expect(checkSameSite({ ...noSite, VERCEL_ENV: 'production' })[0]).toContain('SITE_URL is not set');
        expect(checkSameSite(noSite)).toEqual([]);
    });

    it('lets the owner accept a cross-site API on purpose, but still requires https', () => {
        const other = { ...split, VITE_API_BASE: 'https://api.other.com/api/v1', ALLOW_CROSS_SITE_API: '1' };
        expect(checkSameSite(other)).toEqual([]);
        expect(checkSameSite({ ...other, VITE_API_BASE: 'http://api.other.com/x' }).join(' ')).toContain('must be https');
    });

    it('skips preview builds (they live on *.vercel.app and use the staging API)', () => {
        expect(checkSameSite({ ...split, VERCEL_ENV: 'preview', SITE_URL: 'https://jobhot.vercel.app' })).toEqual([]);
    });
});
