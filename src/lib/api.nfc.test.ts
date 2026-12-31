import { afterEach, describe, expect, it, vi } from 'vitest';
import { nfcReplacer, rest } from './api';

afterEach(() => vi.unstubAllGlobals());

describe('NEW-124: the client sends NFC', () => {
    const nfc = 'Trưởng Phòng Đào Tạo'.normalize('NFC');
    const nfd = nfc.normalize('NFD');

    it('normalises body strings and query values, not secrets', async () => {
        expect(nfd).not.toBe(nfc);
        const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
        vi.stubGlobal('fetch', fetch);
        await rest('/things', { method: 'POST', query: { keyword: nfd }, body: { nested: [{ title: nfd }], password: nfd }, auth: false });
        const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
        expect(decodeURIComponent(url)).toContain(`keyword=${nfc}`);
        expect(JSON.parse(init.body as string)).toEqual({ nested: [{ title: nfc }], password: nfd });
        expect(nfcReplacer('accessToken', nfd)).toBe(nfd);
    });
});
