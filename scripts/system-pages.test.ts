// UI-14: what keeps the system pages from rotting, without a browser. The behaviour is in src/components/system/System.test.tsx; the pages in a browser are in a11y-check.py and
// responsive-check.py. This file checks the wiring that a unit test of one component cannot see.
import { PathOrFileDescriptor } from 'fs';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');

describe('routes (UI-14)', () => {
    const routes = read('src/routes/index.tsx');
    it('an unknown address shows the 404 page instead of redirecting to the home page', () => {
        expect(routes).toMatch(/path="\*" element=\{<NotFoundPage \/>\}/);
        expect(routes).not.toMatch(/path="\*" element=\{<Navigate/);
    });
    it('every route sits inside the error boundary, and the privacy banner is mounted once', () => {
        expect(routes).toContain('<RouteErrorBoundary>');
        expect(routes.match(/<ConsentBanner \/>/g)).toHaveLength(1);
    });
    it('the wrong role gets the 403 page, not a silent redirect', () => {
        const guard = read('src/routes/PrivateRoute.tsx');
        expect(guard).toContain('<Forbidden />');
        expect(guard).not.toMatch(/Navigate to=\{role/);
    });
});

describe('maintenance (UI-14)', () => {
    it('both fetch helpers in api.ts announce a 503, and the gate wraps the app', () => {
        expect(read('src/lib/api.ts').match(/announceMaintenance\(\)/g)?.length).toBeGreaterThanOrEqual(2);
        expect(read('src/providers/AppProviders.tsx')).toContain('<MaintenanceGate>');
    });
});

describe('consent (UI-14)', () => {
    it('error reports are sent only after the visitor agreed', () => {
        const src = read('src/lib/errorReporting.ts');
        expect(src).toContain('diagnosticsAllowed()');
        expect(src.indexOf('diagnosticsAllowed()')).toBeLessThan(src.indexOf('fetch('));
    });
    it('the footer can reopen the choice, and the privacy page names the stored key', () => {
        expect(read('src/components/layout/SiteFooter.tsx')).toContain('openConsentPanel');
        expect(read('src/pages/Privacy.tsx')).toContain('jobhot.consent');
    });
    it('browser checks start from an answered banner, with the same key the app reads', () => {
        const py = read('scripts/dark-check.py');
        expect(py).toContain('CONSENT_INIT');
        expect(py).toContain('jobhot.consent');
        expect(read('src/lib/consent.ts')).toContain("'jobhot.consent'");
    });
    it('the test sessions use roles the app knows (a wrong role was once redirected away silently)', () => {
        const py = read('scripts/dark-check.py');
        expect(py).not.toContain('job_seeker');
        expect(py).toMatch(/"seeker": \{[^}]*"role": "user"/);
    });
});

describe('wiring (UI-14)', () => {
    it('docs exist and the a11y and responsive checks drive the new pages', () => {
        expect(existsSync('docs/system-pages.md')).toBe(true);
        expect(read('scripts/a11y-check.py')).toContain('def system_scenarios');
        expect(read('scripts/responsive-check.py')).toContain('maintenance screen');
        expect(read('scripts/dark-check.py')).toContain('/khong-co-trang-nay');
    });
});
