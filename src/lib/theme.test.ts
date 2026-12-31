import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, readTheme, setTheme, THEME_KEY } from './theme';

const metas = () => {
    document.head.innerHTML = '<meta name="theme-color" content="#FFF8F0" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#16110E" media="(prefers-color-scheme: dark)">';
    return () => [...document.querySelectorAll('meta[name="theme-color"]')].map((meta) => meta.getAttribute('content'));
};

afterEach(() => {
    vi.restoreAllMocks();
    setTheme('system');
    localStorage.clear();
});

describe('theme choice (NEW-140)', () => {
    it('sets data-theme and the browser bar colour, and follows the system again', () => {
        const colors = metas();
        setTheme('dark');
        expect(document.documentElement.dataset.theme).toBe('dark');
        expect(localStorage.getItem(THEME_KEY)).toBe('dark');
        expect(colors()).toEqual(['#16110E', '#16110E']);
        setTheme('system');
        expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
        expect(localStorage.getItem(THEME_KEY)).toBeNull();
        expect(colors()).toEqual(['#FFF8F0', '#16110E']);
    });

    it('works when storage is refused, and ignores a value it does not know', () => {
        localStorage.setItem(THEME_KEY, 'purple');
        expect(readTheme()).toBe('system');
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        expect(() => setTheme('light')).not.toThrow();
        expect(document.documentElement.dataset.theme).toBe('light');
    });

    it('is applied before the app loads by the same rules (src/theme-init.ts)', async () => {
        const source = (await import('../../src/theme-init.ts?raw')).default;
        for (const stored of ['dark', 'light', 'junk', null]) {
            const colors = metas();
            document.documentElement.removeAttribute('data-theme');
            if (stored) localStorage.setItem(THEME_KEY, stored);
            else localStorage.removeItem(THEME_KEY);
            new Function(source)();
            const early = [document.documentElement.getAttribute('data-theme'), colors()];
            applyTheme(readTheme());
            expect(early).toEqual([document.documentElement.getAttribute('data-theme'), colors()]);
        }
    });
});
