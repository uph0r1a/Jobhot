import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const sources = walk('src').filter((file) => file.endsWith('.tsx') && !file.includes('.test.'));

describe('shared primitives rules (DES-04)', () => {
    it('uses no inline style attribute anywhere in the app', () => {
        expect(sources.filter((file) => /\sstyle=\{/.test(readFileSync(file, 'utf8')))).toEqual([]);
    });

    it('uses no emoji in the primitives', () => {
        expect(sources.filter((file) => file.startsWith(join('src', 'components', 'ui')) && /\p{Extended_Pictographic}/u.test(readFileSync(file, 'utf8')))).toEqual([]);
    });
});
