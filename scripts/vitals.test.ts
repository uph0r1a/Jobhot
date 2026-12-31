// UI-17: what keeps the Core Web Vitals work from rotting, without a browser: the first download stays small, only the entry pages are in it, the landing page does not read the whole
// job set, images and logos are light, and the measuring script's own arithmetic is right. The real measurement is scripts/vitals-check.py (docs/performance.md).
import { PathOrFileDescriptor } from 'fs';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');
const built = existsSync('dist/index.html');

describe('first download (UI-17)', () => {
    const html = built ? read('dist/index.html') : '';
    const gz = (href: string | undefined) => gzipSync(readFileSync(`dist${href}`)).length;
    const scripts = [...html.matchAll(/<(?:script|link)[^>]*(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
    const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="(\/assets\/[^"]+\.css)"/g)].map((m) => m[1]);

    it.skipIf(!built)('the JavaScript needed to show the first page is under 150 KB gzip (raised from 120 KB by the owner on 2026-12-31 until the size work, NEW-241)', () => {
        const total = [...new Set(scripts)].reduce((sum, href) => sum + gz(href), 0);
        expect(scripts.length).toBeGreaterThanOrEqual(2);
        expect(total / 1024).toBeLessThan(150);
    });

    it.skipIf(!built)('the stylesheet is at most 14 KB gzip', () => {
        expect(styles.length).toBe(1);
        expect(gz(styles[0]) / 1024).toBeLessThan(14);
    });

    it.skipIf(!built)('the employer and admin dashboards, register and the account page are not in the first download', () => {
        const entry = [...new Set(scripts)].map((href) => read(`dist${href}`)).join('\n');
        for (const marker of ['Nhật ký quản trị', 'Quản lý danh mục', 'Tất cả vai trò', 'Ảnh đại diện']) expect(entry.includes(marker), marker).toBe(false);
    });
});

describe('what the code does for the vitals (UI-17)', () => {
    const routes = read('src/routes/index.tsx');
    it('every page except the landing page, the job list and sign-in is a lazy chunk with a screen-high fallback', () => {
        for (const page of ['JobDetail', 'Companies', 'Register', 'ForgotPassword', 'Saved', 'Applications', 'Account', 'Employer', 'Dashboard', 'Contact', 'About', 'Privacy', 'Terms'])
            expect(routes, page).toContain(`lazy(() => import('../pages/${page}'))`);
        for (const page of ['Landing', 'Jobs', 'Login']) expect(routes, page).toMatch(new RegExp(`import ${page}Page from '../pages/${page}'`));
        expect(routes).toContain('min-h-svh');
    });
    it('the loading states of the pages that replace a skeleton are a screen high, so the footer does not jump when the content arrives', () => {
        expect(read('src/pages/JobDetail.tsx')).toMatch(/DetailSkeleton[\s\S]{0,120}min-h-svh/);
    });
    it('the landing page asks for a few jobs, not for the whole set', () => {
        const landing = read('src/pages/Landing.tsx');
        expect(landing).toContain('fetchLatestJobs(6)');
        expect(landing).not.toMatch(/fetchJobs\(/);
    });
    it('avatars and logos are lazy, decoded off the main thread, and registration resizes to at most 256 px', () => {
        for (const file of ['Avatar', 'CompanyAvatar']) expect(read(`src/components/ui/${file}.tsx`), file).toMatch(/loading="lazy" decoding="async"/);
        expect(read('src/pages/Register.tsx')).toMatch(/const MAX = 256;/);
    });
    it('the framework has its own chunk, so a release that changes only the app keeps it cached', () => {
        expect(read('vite.config.ts')).toMatch(/manualChunks[\s\S]{0,200}'vendor'/);
    });
    it('nothing blocks the render from the head but the stylesheet: no web font service, no synchronous script', () => {
        const html = read('index.html');
        expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
        expect(html).not.toMatch(/<script(?![^>]*type="module")[^>]*src=/);
    });
    // NEW-140, the one exception: a forced light or dark theme cannot be applied "before the first paint" by anything that waits for it.
    it.skipIf(!built)('the only synchronous script in the built head is the theme loader, and it stays tiny', () => {
        const blocking = [...read('dist/index.html').matchAll(/<script(?![^>]*type="module")[^>]*src="([^"]+)"/g)].map((match) => match[1]);
        expect(blocking).toEqual(['/theme-init.js']);
        expect(readFileSync('dist/theme-init.js').length).toBeLessThan(600);
    });
});

describe('vitals-check.py arithmetic (UI-17)', () => {
    const python = spawnSync('python3', ['-c', 'pass'], { stdio: 'ignore' }).status === 0;
    const cls = (shifts: number[][]) => {
        const code = `import sys; sys.path.insert(0, 'scripts'); import importlib.util; s = importlib.util.spec_from_file_location('v', 'scripts/vitals-check.py'); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); print(round(m.cls_of(${JSON.stringify(shifts)}), 4))`;
        return Number(spawnSync('python3', ['-c', code], { encoding: 'utf8' }).stdout.trim());
    };
    it.skipIf(!python)('CLS is the largest session window: shifts under 1 s apart add up, a pause or 5 s starts a new window', () => {
        expect(cls([])).toBe(0);
        expect(
            cls([
                [100, 0.05],
                [600, 0.05],
                [3000, 0.04],
            ]),
        ).toBe(0.1); // 0.05 + 0.05 in one window; 0.04 alone
        expect(
            cls([
                [0, 0.03],
                [900, 0.03],
                [1800, 0.03],
                [2700, 0.03],
                [3600, 0.03],
                [4500, 0.03],
                [5400, 0.03],
            ]),
        ).toBe(0.18); // 6 shifts in 5 s, then the 7th starts a new window
    });
    it('the budgets are the ones in the row: LCP 2.5 s, CLS 0.1, INP 200 ms', () => {
        const script = read('scripts/vitals-check.py');
        expect(script).toMatch(/\("LCP_MAX", 2500\), \("CLS_MAX", 0\.1\), \("INP_MAX", 200\)/);
    });
});
