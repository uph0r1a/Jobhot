import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// DES-08: the arithmetic behind the glass utility, read from docs/design/tokens.css so a change to a colour or to the glass opacity is checked.
// scripts/glass-check.py measures the same thing on rendered pixels in a browser (CI job `proxy`); this one needs no browser.
const tokens = readFileSync('docs/design/tokens.css', 'utf8');
const color = (name: string) => {
    const match = tokens.match(new RegExp(`--color-${name}:\\s*(#[0-9A-Fa-f]{6})`));
    if (!match) throw new Error(`token --color-${name} not found`);
    return match[1];
};
const rgb = (hex: string | undefined) => [1, 3, 5].map((i) => parseInt(hex!.slice(i, i + 2), 16));
const luminance = (hex: any) => {
    const [r, g, b] = rgb(hex).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string | undefined, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};
const over = (top: string | undefined, alpha: string | number | undefined, bottom: string | undefined) =>
    '#' +
    rgb(top)
        .map((v, i) =>
            Math.round(Number(alpha) * v + (1 - Number(alpha)) * rgb(bottom)[i])
                .toString(16)
                .padStart(2, '0'),
        )
        .join('');

const glass = tokens.slice(tokens.indexOf('@utility glass'), tokens.indexOf('@utility focus-ring'));
// The glass colour is the page background (--glass-rgb, one value per theme), so only the opacity is read here.
const alpha = (block: string) => Number(block.match(/rgb\(var\(--glass-rgb\) \/ ([0-9.]+)\)/)?.[1]);
const supportsBlock = glass.slice(glass.indexOf('@supports'), glass.indexOf('@media'));
const BASE_ALPHA = alpha(glass.slice(0, glass.indexOf('@supports')));
const GLASS_ALPHA = alpha(supportsBlock);
const CREAM = color('cream');
// What can be behind floating chrome: nothing darker than black, the footer's ink band, the brightest accent, white.
const BACKDROPS = { black: '#000000', 'ink band': color('ink'), ember: color('ember'), white: '#FFFFFF' };
const TEXT_ON_GLASS = { ink: color('ink'), muted: color('muted') };

describe('glass utility', () => {
    it('has the three states direction.md requires: near-solid default, translucent with blur, solid for reduced transparency', () => {
        expect(BASE_ALPHA).toBeGreaterThanOrEqual(0.9);
        expect(supportsBlock).toContain('backdrop-filter: blur(');
        expect(glass).toMatch(/@media \(prefers-reduced-transparency: reduce\)\s*{[^}]*background: var\(--color-cream\);[^}]*backdrop-filter: none/s);
    });

    it('keeps text at 4.5:1 or better over the worst backdrop, in every state', () => {
        for (const [state, a] of [
            ['glass', GLASS_ALPHA],
            ['no-backdrop-filter fallback', BASE_ALPHA],
            ['reduced transparency', 1],
        ]) {
            for (const [backdropName, backdrop] of Object.entries(BACKDROPS)) {
                for (const [textName, text] of Object.entries(TEXT_ON_GLASS)) {
                    const ratio = contrast(text, over(CREAM, a, backdrop));
                    expect(ratio, `${textName} on ${state} over ${backdropName}`).toBeGreaterThanOrEqual(4.5);
                }
            }
        }
    });

    it('would have caught the original 0.72 opacity (muted text over a dark backdrop was 3.6:1)', () => {
        expect(contrast(color('muted'), over(CREAM, 0.72, '#000000'))).toBeLessThan(4.5);
    });

    it('does not allow ember-deep text on glass: it fails over a dark backdrop at any opacity used here', () => {
        expect(contrast(color('ember-deep'), over(CREAM, GLASS_ALPHA, '#000000'))).toBeLessThan(4.5);
    });
});

describe('design frames stay in step with the utility (DES-09)', () => {
    it('every frame uses the same glass opacity as tokens.css', () => {
        const frames = readdirSync('docs/design/frames').filter((name) => name.endsWith('.html'));
        expect(frames.length).toBeGreaterThan(0);
        for (const name of frames) {
            const html = readFileSync(`docs/design/frames/${name}`, 'utf8');
            expect(html, name).toContain(`rgba(255,248,240,${String(GLASS_ALPHA).replace(/^0/, '')})`);
        }
    });
});

// UI-02: the same arithmetic in the dark theme. Light text sits on a dark glass; what can be behind it is anything the page can show, and the brightest
// things are a white image or the embedded map, so white and the orange fill are the worst cases.
const darkBlock = tokens.slice(tokens.indexOf(':root[data-theme="dark"]'));
const darkColor = (name: string) => {
    const match = darkBlock.match(new RegExp(`--color-${name}:\\s*(#[0-9A-Fa-f]{6})`));
    if (!match) throw new Error(`dark token --color-${name} not found`);
    return match[1];
};

describe('glass utility in the dark theme', () => {
    const DARK_CREAM = darkColor('cream');
    const DARK_BACKDROPS = { black: '#000000', white: '#FFFFFF', ember: color('ember'), 'light page (a forced mismatch)': '#FFF8F0' };
    const DARK_TEXT = { ink: darkColor('ink'), muted: darkColor('muted') };

    it('keeps text at 4.5:1 or better over the worst backdrop, in every state', () => {
        for (const [state, a] of [
            ['glass', GLASS_ALPHA],
            ['no-backdrop-filter fallback', BASE_ALPHA],
            ['reduced transparency', 1],
        ]) {
            for (const [backdropName, backdrop] of Object.entries(DARK_BACKDROPS)) {
                for (const [textName, text] of Object.entries(DARK_TEXT)) {
                    expect(contrast(text, over(DARK_CREAM, a, backdrop)), `${textName} on ${state} over ${backdropName}`).toBeGreaterThanOrEqual(4.5);
                }
            }
        }
    });

    it("glass colour in each theme is that theme's page background", () => {
        expect(tokens).toMatch(/:root\s*{\s*color-scheme: light;\s*--glass-rgb: 255 248 240;/);
        expect(darkBlock).toContain('--glass-rgb: 22 17 14;');
        expect(rgb(DARK_CREAM).join(' ')).toBe('22 17 14');
    });
});
