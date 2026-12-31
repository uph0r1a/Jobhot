import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

describe('toCsv (FEAT-10)', () => {
    it('quotes, neutralises formulas and keeps Vietnamese', async () => {
        const bytes = new Uint8Array(await toCsv(['Tên'], [['=1+1'], ['a "b", c'], [null], [3]]).arrayBuffer());
        expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
        expect(new TextDecoder().decode(bytes)).toBe('"Tên"\r\n"\'=1+1"\r\n"a ""b"", c"\r\n""\r\n"3"');
    });
});
