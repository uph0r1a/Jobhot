// BUG-16: "a deadline ends with the day in Vietnam" is written once on each side. A second offset is how the three old calculations came about.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = (dir: string, extension: RegExp): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) return ['bin', 'obj'].includes(entry.name) ? [] : files(join(dir, entry.name), extension);
        return extension.test(entry.name) && !/\.test\./.test(entry.name) ? [join(dir, entry.name)] : [];
    });

const having = (dir: string, extension: RegExp, pattern: RegExp) => files(dir, extension).filter((file) => pattern.test(readFileSync(file, 'utf8')));

describe('one deadline rule (BUG-16)', () => {
    it('writes the Vietnam offset only in JobCalendar.cs', () => {
        expect(having('backend/src', /\.cs$/, /FromHours\(-?7\)|AddHours\(-?7\)/)).toEqual([join('backend/src', 'JobHot.Domain', 'JobCalendar.cs')]);
    });

    it('writes it only in format.ts in the front end', () => {
        expect(having('src', /\.tsx?$/, /7 \* 3_?600_?000/)).toEqual([join('src', 'lib', 'format.ts')]);
    });
});
