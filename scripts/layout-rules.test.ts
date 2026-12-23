import { PathOrFileDescriptor } from 'fs';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// UI-06: the rules in docs/design/layout.md, as checks. A page does not invent a container width, a full-height frame uses the dynamic viewport, and every bar fixed
// to a screen edge clears the notch / home indicator.
const root = process.cwd();
const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.name === 'gallery') return [];
        if (entry.isDirectory()) return sources(join(dir, entry.name));
        return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [join(dir, entry.name)] : [];
    });
const files = sources(join(root, 'src'));
const read = (file: PathOrFileDescriptor) => readFileSync(file, 'utf8');
const rel = (file: string) => file.replace(root, '');

describe('layout rules (docs/design/layout.md)', () => {
    it('has files to check and the doc exists', () => {
        expect(files.length).toBeGreaterThan(70);
        expect(existsSync(join(root, 'docs/design/layout.md'))).toBe(true);
    });

    it('declares viewport-fit=cover, or the safe-area insets are always 0 on iOS', () => {
        for (const html of ['index.html', 'gallery.html']) expect(read(join(root, html)), html).toMatch(/<meta name="viewport"[^>]*viewport-fit=cover/);
    });

    it('uses the container tokens, not pixel widths', () => {
        expect(files.filter((file: any) => /max-w-\[(1200|1280|760)px\]/.test(read(file))).map(rel)).toEqual([]);
        const css = read(join(root, 'src/index.css'));
        expect(css).toMatch(/--container-page:\s*75rem/);
        expect(css).toMatch(/--container-wide:\s*80rem/);
        expect(css).toMatch(/--container-reading:\s*47\.5rem/);
    });

    it('has no full-height frame in 100vh (min-h-screen / h-screen): the three shells use the dynamic viewport', () => {
        expect(files.filter((file: any) => /\b(min-h|h)-screen\b/.test(read(file))).map(rel)).toEqual([]);
        for (const shell of ['src/components/layout/PublicLayout.tsx', 'src/components/layout/AuthLayout.tsx', 'src/components/dashboard/DashboardShell.tsx']) {
            expect(read(join(root, shell)), shell).toMatch(/min-h-dvh/);
        }
    });

    it('gives every element fixed to the bottom edge a safe-area inset', () => {
        const offenders = files.filter((file: any) =>
            read(file)
                .split('\n')
                .some((line) => /\bfixed\b/.test(line) && /\bbottom-/.test(line) && !/safe-area-inset-bottom|pb-safe/.test(line)),
        );
        expect(offenders.map(rel)).toEqual([]);
    });

    it('the sticky top bars clear the status bar', () => {
        expect(read(join(root, 'src/components/layout/SiteHeader.tsx'))).toMatch(/sticky top-0[^"]*env\(safe-area-inset-top\)/);
        expect(read(join(root, 'src/components/dashboard/DashboardShell.tsx'))).toMatch(/sticky top-0[^"]*pt-safe/);
    });

    it('defines the safe-area utilities the shells use', () => {
        const css = read(join(root, 'src/index.css'));
        expect(css).toMatch(/@utility pb-safe[^}]*safe-area-inset-bottom/);
        expect(css).toMatch(/@utility pt-safe[^}]*safe-area-inset-top/);
        expect(css).toMatch(/@utility px-page[\s\S]*safe-area-inset-left/);
    });
});
