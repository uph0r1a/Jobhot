import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// UI-02: the dark theme only works if no component paints with a colour that does not follow the tokens, and if the few tokens that flip are never paired
// with one that does not (ink text on the orange fill: ink turns light in dark mode). Reads the source files; no browser needed.
const files: string[] = [];
const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(tsx?|css)$/.test(entry) && !/\.test\.|\.d\.ts$/.test(entry)) files.push(path);
    }
};
walk('src');
const lines = files.flatMap((file) =>
    readFileSync(file, 'utf8')
        .split('\n')
        .map((text, i) => ({ file, line: i + 1, text })),
);
const where = (hits: any[]) => hits.map((h: { file: any; line: any; text: string }) => `${h.file}:${h.line}  ${h.text.trim().slice(0, 100)}`);

describe('colours in the source follow the tokens', () => {
    it('no Tailwind palette colour (bg-white, text-red-500, ...): use a token, white and black do not flip', () => {
        const palette =
            /\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|decoration|placeholder|caret|accent|shadow)-(?:white|black|gray|slate|zinc|neutral|stone|red|green|blue|yellow|orange|amber|emerald|purple|violet|indigo|pink|rose|teal|cyan|sky|lime|fuchsia)\b/;
        expect(where(lines.filter((l) => palette.test(l.text)))).toEqual([]);
    });

    it('no hard-coded colour value in a component or in index.css', () => {
        const literal = /#[0-9A-Fa-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/;
        const hits = lines.filter((l) => literal.test(l.text) && !l.text.trimStart().startsWith('//') && !l.text.trimStart().startsWith('*') && !l.text.trimStart().startsWith('/*'));
        expect(where(hits)).toEqual([]);
    });

    it('no arbitrary colour in a class (bg-[#fff], text-[rgb(...)])', () => {
        expect(where(lines.filter((l) => /\b(?:bg|text|border|ring|fill|stroke)-\[(?:#|rgb|hsl|oklch|color:)/.test(l.text)))).toEqual([]);
    });

    it('nothing uses a dark: variant: the theme comes from the tokens, a dark: class would be a second source of truth', () => {
        expect(where(lines.filter((l) => /(?:^|[\s"'`])dark:/.test(l.text)))).toEqual([]);
    });
});

describe('pairings that would break in one theme', () => {
    // A class list is one JSX/string literal; check each literal on its own, not the whole line.
    const literals = lines.flatMap((l) => [...l.text.matchAll(/(["'`])((?:(?!\1).)*)\1/g)].map((m) => ({ ...l, text: m[2] })));
    const has = (text: string | undefined, token: string) => new RegExp(`(?:^|[\\s:])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:/\\d+)?(?=$|[\\s"'])`).test(text!);

    it('text on the orange fill is text-on-ember, never ink/cream (they flip with the theme)', () => {
        const hits = literals.filter((l) => has(l.text, 'bg-ember') && (has(l.text, 'text-ink') || has(l.text, 'text-cream') || has(l.text, 'text-white')));
        expect(where(hits)).toEqual([]);
    });

    it('text on the band is text-on-band, never ink/cream', () => {
        const hits = literals.filter((l) => has(l.text, 'bg-band') && (has(l.text, 'text-ink') || has(l.text, 'text-cream') || has(l.text, 'text-muted')));
        expect(where(hits)).toEqual([]);
    });

    it('solid fills carry text-on-solid, never white or ink', () => {
        const hits = literals.filter((l) => (has(l.text, 'bg-danger-solid') || has(l.text, 'bg-ember-solid') || has(l.text, 'peer-checked:bg-ember-solid')) && !has(l.text, 'text-on-solid'));
        expect(where(hits)).toEqual([]);
    });

    it('a dialog backdrop uses the scrim token, not ink (ink is light in dark mode)', () => {
        expect(where(literals.filter((l) => /backdrop:bg-(?:ink|cream|black)/.test(l.text)))).toEqual([]);
    });

    it('the tokens the migration introduced are really used', () => {
        const all = lines.map((l) => l.text).join('\n');
        for (const token of ['text-on-ember', 'bg-band', 'text-on-band', 'bg-danger-solid', 'text-on-solid', 'bg-ember-solid', 'backdrop:bg-scrim']) expect(all, token).toContain(token);
    });
});
