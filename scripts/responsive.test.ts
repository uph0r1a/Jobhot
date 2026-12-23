// UI-15: what keeps the responsive work from rotting, without a browser. The real check is scripts/responsive-check.py (four widths, no horizontal scroll, 44 px touch targets).
import { PathOrFileDescriptor } from 'fs';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');

describe('touch-sized controls (UI-15)', () => {
    it.each([
        ['src/components/ui/Logo.tsx', 'min-h-11'],
        ['src/components/layout/SiteFooter.tsx', 'min-h-11'],
        ['src/components/ui/Field.tsx', 'h-11'],
        ['src/components/ui/PasswordField.tsx', 'size-11'],
        ['src/components/dashboard/kit.tsx', 'min-h-11'],
        ['src/pages/Landing.tsx', 'min-h-11'],
        ['src/pages/Login.tsx', 'min-h-11'],
        ['src/pages/Contact.tsx', 'min-h-11'],
    ])('%s keeps its %s', (file, cls) => {
        expect(read(file)).toContain(cls);
    });
    it('no control goes back to a 40 px height on the dashboard filters, pills or password toggle', () => {
        expect(read('src/components/dashboard/kit.tsx')).not.toContain('min-h-10 rounded-pill');
        expect(read('src/components/ui/PasswordField.tsx')).not.toContain('size-10');
    });
});

describe('the page does not scroll sideways (UI-15)', () => {
    it('the root layout hides nothing with overflow-x: hidden on body (that would only hide the bug)', () => {
        const css = read('src/index.css') + read('docs/design/tokens.css');
        expect(css).not.toMatch(/body\s*\{[^}]*overflow-x:\s*hidden/);
    });
    it('index.html has a viewport meta that does not disable zoom', () => {
        const html = read('index.html');
        expect(html).toMatch(/name="viewport"[^>]*width=device-width/);
        expect(html).not.toMatch(/user-scalable=no|maximum-scale=1(\.0)?[",\s]/);
    });
});

describe('wiring (UI-15)', () => {
    it('script, docs, make target and CI job exist, and the widths are the four of the task', () => {
        expect(existsSync('docs/responsive.md')).toBe(true);
        expect(read('Makefile')).toContain('responsive:');
        const py = read('scripts/responsive-check.py');
        for (const w of ['"360"', '"768"', '"1024"', '"1440"']) expect(py).toContain(w);
        expect(py).toContain('MIN_TARGET = 44');
        const ci = read('.github/workflows/ci.yml');
        expect(ci).toContain('responsive-check.py');
        expect(ci).toContain('playwright==1.63.0');
    });
});
