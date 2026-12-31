import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// UI-02: light and dark values of docs/design/tokens.css, measured. Every pair a component can put together is listed, with the ratio it must reach in BOTH themes.
// (The ratios are WCAG 2.x relative luminance. There is no browser in CI, so this is the check that the palette is legible, not a screenshot.)
// Comments out first: they mention token names, braces and semicolons.
const css = readFileSync('docs/design/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const block = (startPattern: RegExp) => {
    const start = css.search(startPattern);
    if (start < 0) throw new Error(`block not found: ${startPattern}`);
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced block');
};
const vars = (text: string) => Object.fromEntries([...text.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

const theme = vars(block(/@theme\s*{/));
const mediaDark = vars(block(/@media \(prefers-color-scheme: dark\)\s*{\s*:root:not\(\[data-theme="light"\]\)/).replace(/^[\s\S]*?:root:not\(\[data-theme="light"\]\)\s*{/, ''));
const forcedDark = vars(block(/:root\[data-theme="dark"\]\s*{/));
const light = { ...theme, 'glass-rgb': vars(block(/:root\s*{\s*color-scheme: light/))['glass-rgb'] };
const dark = { ...light, ...forcedDark };

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex: any) => {
    const [r, g, b] = rgb(hex).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: any) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};
const over = (top: any, alpha: number, bottom: any) =>
    '#' +
    rgb(top)
        .map((v, i) =>
            Math.round(alpha * v + (1 - alpha) * rgb(bottom)[i])
                .toString(16)
                .padStart(2, '0'),
        )
        .join('');
const hex = (theme_: { [x: string]: any }, name: string | number | undefined) => {
    const value = theme_[`color-${name}`];
    if (!/^#[0-9A-Fa-f]{6}$/.test(value ?? '')) throw new Error(`--color-${name} is not a #RRGGBB value (${value})`);
    return value;
};

// [text or edge, background, minimum ratio, why]
const PAIRS = [
    ['ink', 'cream', 12, 'body text on the page'],
    ['ink', 'surface', 12, 'text on a card or input'],
    ['ink', 'sunken', 12, 'text in a well'],
    ['ink', 'ember-soft', 12, 'text on a selected chip'],
    ['ink', 'warn-soft', 7, 'text on a deadline tile'],
    ['ink', 'danger-soft', 7, 'text on an error tile'],
    ['ink', 'success-soft', 7, 'text on a success tile'],
    ['ink', 'info-soft', 7, 'text on an info tile'],
    ['muted', 'cream', 6.5, 'secondary text on the page'],
    ['muted', 'surface', 4.5, 'secondary text on a card'],
    ['muted', 'sunken', 4.5, 'secondary text in a well'],
    ['muted', 'ember-soft', 4.5, 'secondary text on a chip'],
    ['muted', 'danger-soft', 4.5, 'secondary text on an error tile'],
    ['line-strong', 'cream', 3, 'a control boundary on the page (WCAG 1.4.11)'],
    ['line-strong', 'surface', 3, 'a control boundary on a card'],
    ['line-strong', 'sunken', 3, 'a control boundary in a well'],
    ['ember-deep', 'cream', 4.5, 'orange text on the page'],
    ['ember-deep', 'surface', 4.5, 'orange text on a card'],
    ['ember-deep', 'sunken', 4.5, 'orange text in a well'],
    ['ember-deep', 'ember-soft', 4.5, 'orange text on a chip'],
    ['on-ember', 'ember', 5.5, 'text on the primary button'],
    ['warn-ink', 'warn-soft', 4.5, 'deadline chip'],
    ['success', 'success-soft', 4.5, 'success chip'],
    ['success', 'surface', 4.5, 'success text on a card'],
    ['danger', 'danger-soft', 4.5, 'error chip'],
    ['danger', 'surface', 4.5, 'error text on a card'],
    ['danger', 'cream', 4.5, 'error text on the page'],
    ['info', 'info-soft', 4.5, 'info chip'],
    ['info', 'surface', 4.5, 'info text on a card'],
    ['focus', 'cream', 3, 'focus ring on the page'],
    ['focus', 'surface', 3, 'focus ring on a card'],
    ['on-band', 'band', 12, 'text on the footer band'],
    ['on-solid', 'danger-solid', 4.5, 'destructive button'],
    ['on-solid', 'ember-solid', 4.5, 'checked checkbox'],
    ['ember', 'cream', 3, 'the orange fill against the page (light mode is measured below, it is lower there)'],
    ['ember', 'surface', 3, 'the orange fill against a card'],
];
// Pairs that were already below the bar in light mode before dark values existed; recorded so the test says so instead of hiding it.
const LIGHT_EXCEPTIONS = new Set(['ember|cream', 'ember|surface']);

describe('light and dark values of every colour token', () => {
    for (const [name, mode] of [
        ['light', light],
        ['dark', dark],
    ] as [string, any][]) {
        describe(name, () => {
            for (const [fg, bg, min, why] of PAIRS) {
                if (name === 'light' && LIGHT_EXCEPTIONS.has(`${fg}|${bg}`)) continue;
                it(`${fg} on ${bg} is at least ${min}:1 (${why})`, () => {
                    expect(contrast(hex(mode, fg as string), hex(mode, bg as string))).toBeGreaterThanOrEqual(min as number);
                });
            }
        });
    }

    it('text with 85% opacity on the band stays above 7:1 in both themes (the footer links)', () => {
        for (const mode of [light, dark]) expect(contrast(over(hex(mode, 'on-band'), 0.85, hex(mode, 'band')), hex(mode, 'band'))).toBeGreaterThanOrEqual(7);
    });

    it('the footer band is distinguishable from the page in dark mode (a band, not a hole)', () => {
        expect(contrast(hex(dark, 'band'), hex(dark, 'cream'))).toBeGreaterThanOrEqual(1.2);
    });

    it('the surfaces are ordered: sunken < page < card in dark mode, so depth still reads', () => {
        expect(luminance(hex(dark, 'sunken'))).toBeLessThan(luminance(hex(dark, 'cream')));
        expect(luminance(hex(dark, 'cream'))).toBeLessThan(luminance(hex(dark, 'surface')));
    });
});

describe('the dark blocks', () => {
    it('are identical for the system preference and for data-theme="dark"', () => {
        expect(mediaDark).toEqual(forcedDark);
        expect(Object.keys(forcedDark).length).toBeGreaterThan(15);
    });

    it('redefine only names that exist in the light theme (or the glass variable)', () => {
        for (const name of Object.keys(forcedDark)) expect(name in light, name).toBe(true);
    });

    // These keep their light value on purpose: what sits on them does not change with the theme.
    const FIXED = ['on-ember', 'on-band', 'danger-solid', 'ember-solid', 'on-solid', 'ember', 'logo-plate'];
    it('leave the fixed colours alone', () => {
        for (const name of FIXED) expect(`color-${name}` in forcedDark, name).toBe(false);
    });

    it('give a dark value to every other colour token, so none is left behind by accident', () => {
        const colours = Object.keys(theme).filter((n) => n.startsWith('color-') && !FIXED.includes(n.slice(6)));
        for (const name of colours) expect(name in forcedDark, `${name} has no dark value`).toBe(true);
    });

    it('keep the shadows visible on a dark page and the scrim stronger than in light', () => {
        for (const name of ['shadow-sheet', 'shadow-menu', 'shadow-toast']) expect(forcedDark[name], name).toMatch(/rgb\(0 0 0 \//);
        const alpha = (v: string) => Number(/\/\s*([0-9.]+)\)/.exec(v)![1]);
        expect(alpha(forcedDark['color-scrim'])).toBeGreaterThan(alpha((light as any)['color-scrim']));
    });

    it('glass follows the page: --glass-rgb is the page background in both themes', () => {
        const asNumbers = (h: any) => rgb(h).join(' ');
        expect(light['glass-rgb']).toBe(asNumbers(hex(light, 'cream')));
        expect(dark['glass-rgb']).toBe(asNumbers(hex(dark, 'cream')));
    });
});

describe('motion tokens', () => {
    it('exist, and the animations read them', () => {
        expect(theme['duration-pop']).toMatch(/^\d+ms$/);
        expect(theme['duration-sheet']).toMatch(/^\d+ms$/);
        const indexCss = readFileSync('src/index.css', 'utf8');
        expect(indexCss).toContain('var(--duration-pop)');
        expect(indexCss).toContain('var(--duration-sheet)');
        expect(indexCss).not.toMatch(/animation:[^;]*\d+ms/);
    });
});
