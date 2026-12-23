import { describe, expect, it } from 'vitest';
import { DEFAULT_DEV_API, resolveDevApiTarget } from '../vite.dev-proxy';

// MIG-07: the dev server's /api proxy target and the VITE_API_URL flag that chooses it.
describe('resolveDevApiTarget (MIG-07)', () => {
    it('points at the local .NET API when nothing is set', () => {
        expect(resolveDevApiTarget({}, {})).toEqual({ target: DEFAULT_DEV_API, via: 'default' });
        expect(DEFAULT_DEV_API).toBe('http://127.0.0.1:8082');
    });

    it('takes VITE_API_URL first, then the older JOBHOT_API, and the process environment before the .env files', () => {
        expect(resolveDevApiTarget({ VITE_API_URL: 'https://staging.jobhot.test' })).toEqual({ target: 'https://staging.jobhot.test', via: 'VITE_API_URL' });
        expect(resolveDevApiTarget({ JOBHOT_API: 'http://127.0.0.1:9000' })).toEqual({ target: 'http://127.0.0.1:9000', via: 'JOBHOT_API' });
        expect(resolveDevApiTarget({ VITE_API_URL: 'http://a.test', JOBHOT_API: 'http://b.test' }).target).toBe('http://a.test');
        expect(resolveDevApiTarget({ VITE_API_URL: 'http://process.test' }, { VITE_API_URL: 'http://file.test' }).target).toBe('http://process.test');
        expect(resolveDevApiTarget({}, { VITE_API_URL: 'http://file.test' }).target).toBe('http://file.test');
    });

    it('treats an empty or blank value as not set', () => {
        expect(resolveDevApiTarget({ VITE_API_URL: '', JOBHOT_API: '   ' })).toEqual({ target: DEFAULT_DEV_API, via: 'default' });
        expect(resolveDevApiTarget({ VITE_API_URL: '  ', JOBHOT_API: 'http://b.test' }).via).toBe('JOBHOT_API');
    });

    it('trims, lower-cases the host and drops a trailing slash', () => {
        expect(resolveDevApiTarget({ VITE_API_URL: '  HTTPS://Staging.JobHot.test/  ' }).target).toBe('https://staging.jobhot.test');
        expect(resolveDevApiTarget({ VITE_API_URL: 'http://127.0.0.1:8083' }).target).toBe('http://127.0.0.1:8083');
    });

    it('stops with a message that names the setting for anything that is not a plain http(s) origin', () => {
        const bad = {
            'not a url': /VITE_API_URL is not a URL/,
            'ftp://x.test': /must start with http/,
            'https://user:pw@x.test': /must not contain a user name or password/, // pragma: allowlist secret
            'https://x.test/api/v1': /no path, query or fragment/,
            'https://x.test/?a=1': /no path, query or fragment/,
            'https://x.test/#top': /no path, query or fragment/,
        };
        for (const [value, message] of Object.entries(bad)) expect(() => resolveDevApiTarget({ VITE_API_URL: value }), value).toThrow(message);
        expect(() => resolveDevApiTarget({ JOBHOT_API: 'nope' })).toThrow(/JOBHOT_API is not a URL/);
    });

    it('never echoes a password back (the URL is rejected before it is quoted)', () => {
        try {
            resolveDevApiTarget({ VITE_API_URL: 'https://user:hunter2@x.test' }); // pragma: allowlist secret
        } catch (error) {
            expect(String(error)).not.toContain('hunter2');
        }
    });

    it('refuses a production origin from PRODUCTION_API_ORIGINS (same list as the preview guard), whatever the case or slash', () => {
        const env = { PRODUCTION_API_ORIGINS: 'https://jobhot.example, https://www.jobhot.example/' };
        expect(() => resolveDevApiTarget({ ...env, VITE_API_URL: 'https://JobHot.Example/' })).toThrow(/production API origin/);
        expect(() => resolveDevApiTarget({ ...env, JOBHOT_API: 'https://www.jobhot.example' })).toThrow(/production API origin/);
        expect(resolveDevApiTarget({ ...env, VITE_API_URL: 'https://staging.jobhot.example' }).target).toBe('https://staging.jobhot.example');
        expect(resolveDevApiTarget({ PRODUCTION_API_ORIGINS: 'garbage,,' }).via).toBe('default');
    });
});
