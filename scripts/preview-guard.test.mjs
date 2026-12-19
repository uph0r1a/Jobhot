import { describe, expect, it } from 'vitest';
import { checkPreviewApi, isPreviewBuild } from './preview-guard.mjs';

const prod = 'https://jobhot.example';
const staging = { VITE_API_BASE: 'https://staging.jobhot.example/api/v1', PRODUCTION_API_ORIGINS: prod };

describe('preview guard (VER-05)', () => {
    it('ignores production and local builds, whatever the API variables say', () => {
        expect(checkPreviewApi({ VERCEL_ENV: 'production', VITE_API_BASE: `${prod}/index.php`, PRODUCTION_API_ORIGINS: prod })).toEqual([]);
        expect(checkPreviewApi({})).toEqual([]);
    });

    it.each([[{ VERCEL_ENV: 'preview' }], [{ CONTEXT: 'deploy-preview' }], [{ CONTEXT: 'branch-deploy' }], [{ DEPLOY_ENV: 'preview' }], [{ DEPLOY_ENV: 'staging' }]])(
        'recognises a preview build from %j',
        (env) => {
            expect(isPreviewBuild(env)).toBe(true);
        },
    );

    it('accepts a preview that points at the staging API', () => {
        expect(checkPreviewApi({ VERCEL_ENV: 'preview', ...staging })).toEqual([]);
    });

    it('rejects a preview that points at production, in either variable, also with another path or case', () => {
        const a = checkPreviewApi({ VERCEL_ENV: 'preview', ...staging, VITE_API_BASE: `${prod}/index.php` });
        expect(a).toHaveLength(1);
        expect(a[0]).toContain('VITE_API_BASE points at the production API');
        const b = checkPreviewApi({ VERCEL_ENV: 'preview', ...staging, VITE_API_BASE: 'HTTPS://JobHot.Example/api/v1' });
        expect(b[0]).toContain('VITE_API_BASE points at the production API');
    });

    it('rejects empty, relative, non-https and malformed API addresses', () => {
        expect(checkPreviewApi({ VERCEL_ENV: 'preview', ...staging, VITE_API_BASE: '' })[0]).toContain('VITE_API_BASE is empty');
        expect(checkPreviewApi({ VERCEL_ENV: 'preview', ...staging, VITE_API_BASE: '/api/v1' })[0]).toContain('absolute https URL');
        expect(checkPreviewApi({ VERCEL_ENV: 'preview', ...staging, VITE_API_BASE: 'http://staging.jobhot.example/api/v1' })[0]).toContain('absolute https URL');
        expect(checkPreviewApi({ VERCEL_ENV: 'preview', ...staging, VITE_API_BASE: 'not a url' })[0]).toContain('absolute https URL');
    });

    it('refuses to guess when the production origins are not configured', () => {
        const problems = checkPreviewApi({ VERCEL_ENV: 'preview', VITE_API_BASE: staging.VITE_API_BASE });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('PRODUCTION_API_ORIGINS is not set');
    });
});

describe('preview guard in proxy mode (VER-03)', () => {
    const base = { VERCEL_ENV: 'preview', PRODUCTION_API_ORIGINS: prod };

    it('accepts a preview whose API_ORIGIN is staging, with the browser using relative paths', () => {
        expect(checkPreviewApi({ ...base, API_ORIGIN: 'https://staging.jobhot.example' })).toEqual([]);
        expect(checkPreviewApi({ ...base, API_ORIGIN: 'https://staging.jobhot.example', VITE_API_BASE: '/server/index.php' })).toEqual([]);
    });

    it('rejects a preview whose API_ORIGIN is production (any case) or not https', () => {
        expect(checkPreviewApi({ ...base, API_ORIGIN: prod })[0]).toContain('API_ORIGIN points at the production API');
        expect(checkPreviewApi({ ...base, API_ORIGIN: 'HTTPS://JobHot.Example' })[0]).toContain('API_ORIGIN points at the production API');
        expect(checkPreviewApi({ ...base, API_ORIGIN: 'http://staging.jobhot.example' })[0]).toContain('API_ORIGIN must be an absolute https URL');
    });

    it('still rejects an absolute VITE_API_* that points at production while proxying', () => {
        const problems = checkPreviewApi({ ...base, API_ORIGIN: 'https://staging.jobhot.example', VITE_API_BASE: `${prod}/index.php` });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('VITE_API_BASE points at the production API');
    });

    it('still needs the production list', () => {
        expect(checkPreviewApi({ VERCEL_ENV: 'preview', API_ORIGIN: 'https://staging.jobhot.example' })[0]).toContain('PRODUCTION_API_ORIGINS is not set');
    });
});
