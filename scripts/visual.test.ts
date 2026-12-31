// UI-18: the visual regression suite stays complete. Fast and browser-free: every component of the library has a gallery case, every case has its baselines in
// all four variants, no baseline is orphaned, and the gallery can never reach the production build. The photographing itself is scripts/visual-check.py.
import { PathOrFileDescriptor } from 'fs';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');
const gallery = read('src/gallery/Gallery.tsx');
const script = read('scripts/visual-check.py');

const cases = [...gallery.matchAll(/<Case id="([a-z-]+)"[^>]*?(\sfocus)?>/g)].map((m) => ({ id: m[1], focus: Boolean(m[2]) }));
const modals = [...gallery.matchAll(/MODALS = \[([^\]]+)\]/g)][0][1].match(/'([a-z-]+)'/g)!.map((m) => m.slice(1, -1));
const variants = ['light.desktop', 'light.phone', 'dark.desktop', 'dark.phone'];
const expected = [...cases.map((c) => c.id), ...cases.filter((c) => c.focus).map((c) => `${c.id}--focus`), ...modals].flatMap((name) => variants.map((v) => `${name}.${v}.png`));

describe('component gallery and baselines (UI-18)', () => {
    it('finds the cases (guards this test against a changed Gallery.tsx layout)', () => {
        expect(cases.length).toBeGreaterThanOrEqual(11);
        expect(modals).toEqual(['dialog-center', 'dialog-sheet', 'dialog-drawer', 'confirm-dialog']);
    });

    it('every component file of the library is used by a gallery case', () => {
        const files = [
            ...readdirSync('src/components/ui')
                .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
                .map((f) => `ui/${f.replace('.tsx', '')}`),
            'dashboard/kit',
            'jobs/JobCard',
            'jobs/SearchBar',
        ];
        const missing = files.filter((f) => !gallery.includes(`components/${f}'`));
        expect(missing, `add a case for these in src/gallery/Gallery.tsx and run: make visual-update`).toEqual([]);
    });

    it('every case has a baseline for the light and dark theme at desktop and phone width, and none is left over', () => {
        const have = readdirSync('tests/visual/baselines').filter((f) => f.endsWith('.png'));
        expect(
            expected.filter((f) => !have.includes(f)),
            'missing baselines: make visual-update',
        ).toEqual([]);
        expect(
            have.filter((f) => !expected.includes(f)),
            'baselines no case produces: make visual-update',
        ).toEqual([]);
    });

    it('baselines are real PNG files of a sane size', () => {
        for (const name of expected) {
            const bytes = readFileSync(`tests/visual/baselines/${name}`);
            expect(bytes.subarray(1, 4).toString(), name).toBe('PNG');
            expect(bytes.length, name).toBeGreaterThan(500);
            expect(bytes.length, name).toBeLessThan(400_000);
            const width = bytes.readUInt32BE(16);
            expect(width, name).toBe(
                name.includes('.phone.') ? (name.startsWith('dialog') || name.startsWith('confirm') ? 390 : 358) : name.startsWith('dialog') || name.startsWith('confirm') ? 1024 : width,
            );
        }
    });

    it('the script photographs the same variants and modals as this test expects', () => {
        expect(script).toContain('THEMES = ("light", "dark")');
        expect(script).toContain('"desktop": {"width": 1024');
        expect(script).toContain('"phone": {"width": 390');
        expect(script).toContain(`MODALS = (${modals.map((m) => `"${m}"`).join(', ')})`);
    });

    it('the gallery is not part of the production build or the image', () => {
        expect(read('index.html')).not.toMatch(/gallery/i);
        expect(read('src/main.tsx')).not.toMatch(/gallery/i);
        expect(read('vite.config.ts')).not.toMatch(/gallery/i);
        expect(read('vite.gallery.config.ts')).toContain("input: 'gallery.html'");
        expect(read('package.json')).toMatch(/"build": "vite build && node scripts\/prerender\.ts"/);
        expect(existsSync('dist/gallery.html')).toBe(false);
        expect(read('Dockerfile')).not.toMatch(/gallery|dist-gallery/);
    });

    it('CI runs it with a pinned Playwright and the browser required', () => {
        const ci = read('.github/workflows/ci.yml');
        expect(ci).toMatch(/pip install playwright==\d+\.\d+\.\d+/);
        expect(ci).toContain('python3 scripts/visual-check.py');
        expect(ci).toMatch(/visual-check\.py\n\s+env:\n\s+REQUIRE_BROWSER: '1'/);
    });

    it('photographs the gallery at a path where src/gallery/main.tsx renders the component gallery, not the Ember design review (UI-18)', () => {
        const path = script.match(/^GALLERY_PATH = "([^"]+)"/m)?.[1] ?? '';
        expect(path).toMatch(/^\/[a-z]/);
        const main = read('src/gallery/main.tsx');
        expect(main).toContain("location.pathname === '/' ? <Ember />");
        expect(script).toContain('{GALLERY_PATH}?modal=');
        expect(script).not.toMatch(/PORT\}\/\?modal|PORT\}\/"/);
    });

    const python = spawnSync('python3', ['-c', 'import PIL'], { stdio: 'ignore' }).status === 0;
    it.skipIf(!python)('the comparison sees a moved border and a filled area, and ignores 1-level noise (--selftest)', () => {
        const run = spawnSync('python3', ['-I', 'scripts/visual-check.py', '--selftest'], { encoding: 'utf8' });
        expect(run.stdout + run.stderr).toContain('selftest: ok');
        expect(run.status).toBe(0);
    });
});
