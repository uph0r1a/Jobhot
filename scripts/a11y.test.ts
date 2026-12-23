// UI-16: what keeps the accessibility work from rotting, without a browser. The real check is scripts/a11y-check.py (axe, keyboard walk, focus rings, dialogs, reduced motion).
import { PathOrFileDescriptor } from 'fs';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');

describe('skip link (UI-16)', () => {
    it('is one shared component that points at #main', () => {
        const src = read('src/components/ui/SkipLink.tsx');
        expect(src).toContain('href="#main"');
        expect(src).toContain('focus:not-sr-only');
    });
    it.each(['SiteHeader', 'AuthLayout', 'DashboardShell'])('%s renders it', (name) => {
        const file = name === 'DashboardShell' ? 'src/components/dashboard/DashboardShell.tsx' : `src/components/layout/${name}.tsx`;
        expect(read(file)).toContain('<SkipLink');
    });
});

describe('labels and headings (UI-16)', () => {
    it('the avatar file input in Register has an accessible name', () => {
        expect(read('src/pages/Register.tsx')).toMatch(/type="file"[^>]*aria-label=|aria-label=[^>]*type="file"/s);
    });
    it('JobCard can render as h2, and the list pages do so (no skipped heading level)', () => {
        expect(read('src/components/jobs/JobCard.tsx')).toContain('headingLevel');
        expect(read('src/pages/Jobs.tsx')).toContain('headingLevel={2}');
        expect(read('src/pages/Saved.tsx')).toContain('headingLevel={2}');
    });
});

describe('focus and motion (UI-16)', () => {
    const tokens = read('docs/design/tokens.css');
    it('the focus ring flips to a light colour inside the dark band (it is ink in light mode, same as the ring)', () => {
        expect(tokens).toMatch(/\.bg-band\s*\{\s*--color-focus:\s*#F6EEE4/);
    });
    it('reduced motion switches animation, transition and smooth scrolling off', () => {
        expect(tokens).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation-duration[\s\S]*scroll-behavior: auto/);
    });
    it('the mobile menu closes on Escape and gives focus back to its button', () => {
        const src = read('src/components/layout/SiteHeader.tsx');
        expect(src).toContain('toggleRef');
        expect(src).toMatch(/key !== 'Escape'/);
    });
});

describe('wiring (UI-16)', () => {
    it('the script, docs, make target and CI job exist', () => {
        expect(existsSync('scripts/a11y-check.py')).toBe(true);
        expect(existsSync('docs/accessibility.md')).toBe(true);
        expect(read('Makefile')).toContain('a11y:');
        const ci = read('.github/workflows/ci.yml');
        expect(ci).toContain('a11y-check.py');
        expect(ci).toContain("REQUIRE_BROWSER: '1'");
        expect(ci).toContain('playwright==1.63.0');
    });
    it('the checker runs axe with the WCAG 2.2 AA tags in both themes and requires a 3:1 focus ring', () => {
        const py = read('scripts/a11y-check.py');
        expect(py).toContain('wcag22aa');
        expect(py).toContain('"dark"');
        expect(py).toMatch(/3:1|< 3/);
    });
});
