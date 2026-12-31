// FEAT-24: every error code the API can send and every form message has English.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en';

const has = (key: string) => Object.prototype.hasOwnProperty.call(en, key);
const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) return ['bin', 'obj'].includes(entry.name) ? [] : files(join(dir, entry.name));
        return entry.name.endsWith('.cs') ? [join(dir, entry.name)] : [];
    });

describe('English coverage (FEAT-24)', () => {
    it('has every error code of the API', () => {
        const codes = files('backend/src').flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/ErrorKind\.\w+,\s*"([a-z_]+\.[a-z0-9_]+)"/g)].map((match) => match[1] ?? ''));
        expect(codes.length).toBeGreaterThan(40);
        expect([...new Set(codes)].filter((code) => !has(`error.${code}`))).toEqual([]);
    });

    it('has every form validation message', () => {
        const missing = ['validation', 'authSchemas', 'formSchemas'].flatMap((name) =>
            [
                ...readFileSync(`src/lib/${name}.ts`, 'utf8')
                    .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
                    .matchAll(/'([^'\n]*[À-ỹ][^'\n]*)'/g),
            ]
                .map((match) => match[1] ?? '')
                .filter((text) => !has(text)),
        );
        expect(missing).toEqual([]);
    });

    it('has every text a screen translates', () => {
        const sources = (dir: string): string[] =>
            readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
                const path = join(dir, entry.name);
                if (entry.isDirectory()) return ['i18n', 'gallery'].includes(entry.name) ? [] : sources(path);
                return /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : [];
            });
        const keys = sources('src').flatMap((file) =>
            [...readFileSync(file, 'utf8').matchAll(/\bt\(\s*'((?:[^'\\\n]|\\.)*)'/g)].map((match) => (match[1] ?? '').replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')),
        );
        expect(keys.length).toBeGreaterThan(500);
        // A plural is looked up under its `_one` / `_other` forms.
        expect([...new Set(keys)].filter((key) => !has(key) && !has(`${key}_other`))).toEqual([]);
    });
});
