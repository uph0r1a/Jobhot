import { describe, expect, it } from 'vitest';
import { checkLegalPages, type Browser } from './smoke-legal';

const browser = (pages: Record<string, string>, visited: string[] = []): Browser => ({
    newPage: () => {
        let current = '';
        return Promise.resolve({
            goto: (url) => {
                current = new URL(url).pathname;
                visited.push(current);
                return Promise.resolve(null);
            },
            locator: () => ({ first: () => ({ innerText: () => Promise.resolve(pages[current] ?? '') }) }),
        });
    },
    close: () => Promise.resolve(),
});

const good = 'Phiên bản ngày 01/12/2026. Công ty Sao.';

describe('smoke-legal (DEP-14 step 5)', () => {
    it('passes when both legal pages render, also with decomposed Vietnamese', async () => {
        const visited: string[] = [];
        expect(await checkLegalPages(browser({ '/privacy': good, '/terms': good.normalize('NFD') }, visited), 'https://x.test')).toBeNull();
        expect(visited).toEqual(['/privacy', '/terms']);
    });

    it('fails on a page without the legal text', async () => {
        expect(await checkLegalPages(browser({ '/privacy': good, '/terms': '404' }), 'https://x.test')).toBe('/terms did not render the legal text');
    });

    it('fails on an operator detail that was never configured', async () => {
        const text = `${good} [chưa được cấu hình]`;
        expect(await checkLegalPages(browser({ '/privacy': text, '/terms': good }), 'https://x.test')).toBe('/privacy shows an unconfigured operator detail');
    });
});
