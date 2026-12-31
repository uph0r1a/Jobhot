// FEAT-25: the installable app. Icons have the sizes the manifest claims, and the service worker never touches the API.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import { describe, expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as { icons: { src: string; sizes: string; purpose?: string }[] };

const code = stripTypeScriptTypes(readFileSync('src/sw.ts', 'utf8'));

const worker = (online: boolean) => {
    const listeners: Record<string, (event: unknown) => void> = {};
    const cache = { match: async (key: unknown) => (key === '/app-shell.html' ? 'cached shell' : undefined), put: async () => {}, keys: async () => [] };
    runInNewContext(code, {
        BUILD_FILES: [],
        URL,
        caches: { open: async () => cache },
        fetch: async () => {
            if (!online) throw new Error('offline');
            return { ok: false, body: 'network' };
        },
        self: { location: { origin: 'https://jobhot.test' }, addEventListener: (type: string, fn: (event: unknown) => void) => (listeners[type] = fn) },
    });
    return (path: string, mode = 'cors', method = 'GET') => {
        let answer: Promise<unknown> | undefined;
        listeners.fetch?.({ request: { url: `https://jobhot.test${path}`, mode, method }, respondWith: (value: Promise<unknown>) => (answer = value) });
        return answer;
    };
};

describe('PWA (FEAT-25)', () => {
    it('has PNG icons of the declared sizes, one of them maskable', () => {
        for (const { src, sizes } of manifest.icons) {
            const png = readFileSync(`public${src}`);
            expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, src).toBe(sizes);
        }
        expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
        expect(readFileSync('index.html', 'utf8')).toContain('apple-touch-icon');
    });

    it('leaves API calls and writes to the network', () => {
        const request = worker(true);
        expect(request('/api/v1/me')).toBeUndefined();
        expect(request('/assets/a.js', 'cors', 'POST')).toBeUndefined();
    });

    it('answers a page with the cached shell only when the network fails', async () => {
        await expect(worker(false)('/jobs', 'navigate')).resolves.toBe('cached shell');
        await expect(worker(true)('/jobs', 'navigate')).resolves.toMatchObject({ body: 'network' });
    });
});
