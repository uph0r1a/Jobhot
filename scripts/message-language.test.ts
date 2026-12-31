import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// BUG-37: what the API tells a person is Vietnamese with its diacritics (English is the SPA's translation of the error code, FEAT-24).
// The HTTP side (status pages, bad requests, rate limits) is checked by backend/tests/e2e/error_language_e2e.py.
const VIETNAMESE = /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i;
/** Only the operator commands (`admin …`) call these, and the command line is English. */
const COMMAND_LINE_ONLY = ['AdminAccountService.cs', 'AdminBootstrapService.cs'];

const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) return ['bin', 'obj'].includes(entry.name) ? [] : sources(join(dir, entry.name));
        return entry.name.endsWith('.cs') ? [join(dir, entry.name)] : [];
    });

describe('BUG-37 API messages are Vietnamese', () => {
    const messages = ['backend/src/JobHot.Application', 'backend/src/JobHot.Api']
        .flatMap(sources)
        .flatMap((file) =>
            COMMAND_LINE_ONLY.some((name) => file.endsWith(name))
                ? []
                : [...readFileSync(file, 'utf8').matchAll(/new Error\(\s*ErrorKind\.\w+,\s*"[\w.]+",\s*\$?"((?:[^"\\]|\\.)*)"/g)].map((match) => ({ file, text: match[1] ?? '' })),
        );

    it('finds the error messages', () => {
        expect(messages.length).toBeGreaterThan(80);
    });

    it('has none that is English or typed without diacritics', () => {
        expect(messages.filter(({ text }) => !VIETNAMESE.test(text))).toEqual([]);
    });

    it('leaves the command-line services to the command line', () => {
        const callers = sources('backend/src/JobHot.Api').filter((file) => !file.includes('Cli') && !file.endsWith('Program.cs'));
        for (const file of callers) expect(readFileSync(file, 'utf8'), file).not.toMatch(/AdminAccountService|AdminBootstrapService/);
    });
});
