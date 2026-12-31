// NEW-106: a LIKE without the search collation would miss Vietnamese words typed without diacritics (đ does not fold in the columns' collations).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const folder = 'backend/src/JobHot.Infrastructure/Persistence';
const sources = readdirSync(folder)
    .filter((name) => name.startsWith('Ef') && name.endsWith('.cs'))
    .map((name) => ({ name, code: readFileSync(`${folder}/${name}`, 'utf8') }));

describe('text search collation (NEW-106)', () => {
    it('collates every LIKE', () => {
        const calls = sources.flatMap(({ name, code }) => [...code.matchAll(/EF\.Functions\.Like\((?!…)([^\n]{0,40})/g)].map((match) => `${name}: ${match[1]}`));
        expect(calls.length).toBeGreaterThan(15);
        expect(calls.filter((call) => !call.includes(': EF.Functions.Collate('))).toEqual([]);
    });

    it('has no search that uses string.Contains on a column', () => {
        // A column is written as entity.Property; lists of ids are lower-case locals, and are not searches.
        const plain = sources.flatMap(({ name, code }) => [...code.matchAll(/\b\w+(\.User)?\.[A-Z]\w*!?\.Contains\([^\n)]*/g)].map((match) => `${name}: ${match[0]}`));
        expect(plain).toEqual([]);
    });
});
