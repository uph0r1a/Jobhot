import { describe, expect, it } from 'vitest';
import { cleanQuery, cx, formatDate, nfc, toLines } from './format';

describe('format helpers', () => {
    it('normalises Vietnamese text to NFC so decomposed input matches stored text', () => {
        const decomposed = 'Nguye\u0302\u0303n';
        expect(nfc(decomposed)).toBe('Nguy\u1EC5n');
        expect(cleanQuery(`  ${decomposed} `)).toBe('Nguy\u1EC5n');
    });

    it('splits multi-line text into trimmed, non-empty lines', () => {
        expect(toLines(' a \n\n b\n')).toEqual(['a', 'b']);
        expect(toLines(null)).toEqual([]);
    });

    it('joins class names and drops falsy parts', () => {
        expect(cx('a', false, null, undefined, 'b')).toBe('a b');
    });

    it('formats a date and falls back to a dash for nothing', () => {
        expect(formatDate('2026-12-03')).toMatch(/2026/);
        expect(formatDate(null)).toBe('—');
    });
});
