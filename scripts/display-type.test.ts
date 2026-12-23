// DES-02 / NEW-80: Vietnamese stacked diacritics need room. Display line-height >= 1.15 (>= 1.25 for all-caps), nothing clips a heading,
// and the build preloads only the critical font files (small payload, no Google Fonts).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files: string[] = [];
const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.tsx') && !p.includes('.test.')) files.push(p);
    }
};
walk('src');

// Tailwind named leadings -> values; leading-[x] and leading-<n> (n/4 rem is irrelevant here: only unitless matter) handled below.
const NAMED = { none: 1, tight: 1.25, snug: 1.375, normal: 1.5, relaxed: 1.625, loose: 2 };
const valueOf = (cls: string) => {
    const m = cls.match(/leading-(none|tight|snug|normal|relaxed|loose|\[([0-9.]+)\])$/);
    if (!m) return undefined;
    return m[2] !== undefined ? Number(m[2]) : (NAMED as any)[m[1]];
};
// every className="…" / '…' literal that sits on one element, with the tag it belongs to
const elements = (text: string) =>
    [...text.matchAll(/<([a-zA-Z0-9]+)\b[^>]*?className=(?:"([^"]*)"|\{?['`]([^'`]*)['`]\}?)/g)].map((m) => ({ tag: m[1], cls: (m[2] ?? m[3] ?? '').split(/\s+/).filter(Boolean) }));

describe('line-height', () => {
    const base = readFileSync('src/index.css', 'utf8');

    it('h1 and h2 default to Fraunces at line-height >= 1.15', () => {
        const rule = base.match(/h1,\s*h2\s*\{([^}]*)\}/)![1];
        expect(rule).toMatch(/font-family:\s*var\(--font-display\)/);
        expect(Number(rule.match(/line-height:\s*([0-9.]+)/)![1])).toBeGreaterThanOrEqual(1.15);
    });

    it('no heading or font-display element is set tighter than 1.15', () => {
        for (const f of files) {
            for (const { tag, cls } of elements(readFileSync(f, 'utf8'))) {
                if (!/^h[1-3]$/.test(tag) && !cls.includes('font-display')) continue;
                for (const c of cls) {
                    const v = valueOf(c.replace(/^[a-z0-9-]+:/, ''));
                    if (v !== undefined) expect(v, `${f}: ${tag} ${c}`).toBeGreaterThanOrEqual(1.15);
                }
            }
        }
    });

    it('all-caps text is set at >= 1.25', () => {
        for (const f of files) {
            for (const { tag, cls } of elements(readFileSync(f, 'utf8'))) {
                if (!cls.includes('uppercase')) continue;
                for (const c of cls) {
                    const v = valueOf(c.replace(/^[a-z0-9-]+:/, ''));
                    if (v !== undefined) expect(v, `${f}: ${tag} uppercase ${c}`).toBeGreaterThanOrEqual(1.25);
                }
            }
        }
    });

    it('the checker itself sees tight leading (guards against a regex that matches nothing)', () => {
        expect(elements('<h1 className="mb-2 leading-[1.05]">x</h1>')).toEqual([{ tag: 'h1', cls: ['mb-2', 'leading-[1.05]'] }]);
        expect(valueOf('leading-[1.05]')).toBe(1.05);
        expect(valueOf('leading-none')).toBe(1);
    });
});

describe('nothing clips a heading', () => {
    it('h1-h3 never carry truncate, overflow-hidden or line-clamp', () => {
        for (const f of files) {
            for (const { tag, cls } of elements(readFileSync(f, 'utf8'))) {
                if (!/^h[1-3]$/.test(tag)) continue;
                for (const c of cls) expect(c, `${f}: <${tag}>`).not.toMatch(/^(?:[a-z0-9-]+:)*(?:truncate|overflow-hidden|line-clamp-\d)$/);
            }
        }
    });
});

describe('font payload (built output)', () => {
    const built = existsSync('dist/index.html');
    const html = built ? readFileSync('dist/index.html', 'utf8') : '';
    const preloads = [...html.matchAll(/<link[^>]*rel="preload"[^>]*>/g)].map((m) => m[0]).filter((l) => l.includes('as="font"'));

    it.skipIf(!built)('preloads exactly the four critical files, as same-origin woff2 with crossorigin', () => {
        expect(preloads).toHaveLength(4);
        for (const l of preloads) {
            expect(l).toMatch(/type="font\/woff2"/);
            expect(l).toMatch(/crossorigin/);
            expect(l).toMatch(/href="\/assets\/[^"]+\.woff2"/);
            expect(l).not.toMatch(/https?:\/\//);
        }
        const names = preloads.map((l) => l.match(/href="([^"]+)"/)![1]).join(' ');
        for (const part of ['be-vietnam-pro-latin-400', 'be-vietnam-pro-vietnamese-400', 'fraunces-latin-opsz', 'fraunces-vietnamese-opsz']) expect(names).toContain(part);
    });

    it.skipIf(!built)('every preloaded file exists and the critical fonts stay under 130 KB', () => {
        let total = 0;
        for (const l of preloads) {
            const path = join('dist', l.match(/href="([^"]+)"/)![1]);
            expect(existsSync(path), path).toBe(true);
            total += statSync(path).size;
        }
        expect(total).toBeLessThan(130 * 1024);
    });

    it.skipIf(!built)('no stylesheet or page asks a font CDN for anything', () => {
        const css = readdirSync('dist/assets')
            .filter((f) => f.endsWith('.css'))
            .map((f) => readFileSync(join('dist/assets', f), 'utf8'))
            .join('\n');
        expect(css + html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
    });

    it.skipIf(!built)('no font file is shipped that no @font-face rule names (dead payload)', () => {
        const css = readdirSync('dist/assets')
            .filter((f) => f.endsWith('.css'))
            .map((f) => readFileSync(join('dist/assets', f), 'utf8'))
            .join('\n');
        for (const f of readdirSync('dist/assets').filter((n) => n.endsWith('.woff2') || n.endsWith('.woff'))) expect(css, f).toContain(f);
    });
});
