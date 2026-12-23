// UI-19: Tailwind only, no !important, no inline styles, design tokens are the single source of truth.
// Runs on source always, and on the built CSS when dist/ exists. Tailwind's own preflight `[hidden]` rule is third-party output and is the one allowed exception.
import { PathOrFileDescriptor } from 'fs';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const walk = (dir: string, out: string[] = []): string[] => {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p, out);
        else out.push(p);
    }
    return out;
};
const src = walk('src').filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\.tsx?$/.test(f));
const read = (f: PathOrFileDescriptor) => readFileSync(f, 'utf8');
const notMatch = (text: string, re: string | RegExp, label: string | undefined) => expect(text, label).not.toMatch(re);

test('no !important in source CSS or tokens', () => {
    for (const f of [...src.filter((f) => f.endsWith('.css')), 'docs/design/tokens.css']) {
        notMatch(read(f).replace(/\/\*[\s\S]*?\*\//g, ''), /!important/, f);
    }
});

test('no Tailwind important modifier (!class) in TSX', () => {
    for (const f of src.filter((f) => f.endsWith('.tsx'))) {
        notMatch(read(f), /["'`\s:]!-?(?:[a-z]+-[a-z0-9[]|(?:flex|grid|block|hidden|border|static|fixed|absolute|relative|truncate)(?=[\s"'`]))/, f);
    }
});

test('no inline style attributes or imperative element.style writes', () => {
    for (const f of src.filter((f) => f.endsWith('.tsx'))) {
        const s = read(f);
        notMatch(s, /\bstyle=\{/, `${f}: style={…}`);
        notMatch(s, /\.style\.[a-zA-Z]+\s*=/, `${f}: .style.x =`);
        notMatch(s, /\.style\.setProperty/, `${f}: setProperty`);
    }
});

test('no arbitrary colour or shadow values in class names (tokens only)', () => {
    for (const f of src.filter((f) => f.endsWith('.tsx'))) {
        const s = read(f);
        notMatch(s, /(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration)-\[(?:#|rgb|hsl|oklch)/, `${f}: arbitrary colour`);
        notMatch(s, /shadow-\[/, `${f}: arbitrary shadow`);
    }
});

test('no hex colours in src CSS outside tokens (tokens.css is the source)', () => {
    for (const f of src.filter((f) => f.endsWith('.css'))) {
        notMatch(read(f).replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-fA-F]{3,8}\b/, f);
    }
});

test('--font-display is defined once, in tokens.css', () => {
    for (const f of src.filter((f) => f.endsWith('.css'))) notMatch(read(f), /--font-display\s*:/, f);
    expect((read('docs/design/tokens.css').match(/--font-display\s*:/g) ?? []).length).toBe(1);
});

test('built CSS: only Tailwind preflight [hidden] uses !important', { skip: !existsSync('dist/assets') }, () => {
    const files = readdirSync('dist/assets').filter((f) => f.endsWith('.css'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
        const css = read(join('dist/assets', f));
        const bad = (css.match(/[^{}]*\{[^{}]*!important[^{}]*\}/g) ?? []).filter((r) => !/\[hidden\]/.test(r));
        expect(bad, f).toEqual([]);
    }
});
