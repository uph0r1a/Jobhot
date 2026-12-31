import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { config } from '../vercel';

// VER-01 (deep links survive a refresh, hashed assets cached a year) and VER-03 (same-origin API proxy), checked on the config
// Vercel receives. It is vercel.ts, not vercel.json, and a `routes`-only config: Vercel refuses `routes` mixed with
// `rewrites`/`headers`, and the proxy's request-header transform exists only on a route.
const FILES = new Set([
    '/index.html',
    '/app-shell.html',
    '/jobs/index.html',
    '/companies/index.html',
    '/about/index.html',
    '/contact/index.html',
    '/manifest.json',
    '/favicon.ico',
    '/robots.txt',
    '/404.html',
    '/assets/index-abc123.js',
    '/assets/be-vietnam-pro-latin-400-normal-xyz.woff2',
]);

/** A small model of Vercel's route phases: routes before `handle: filesystem` run first, then a real file wins, then the rest. */
const BROWSER = 'Mozilla/5.0 (Linux; Android 13) Chrome/127.0 Mobile Safari/537.36 Zalo android/12100752';
function resolveRequest(path: string, agent = BROWSER) {
    const headers = {};
    let afterFilesystem = false;
    for (const route of config.routes) {
        if (route.handle === 'filesystem') {
            afterFilesystem = true;
            if (FILES.has(path)) return { kind: 'file', headers };
            continue;
        }
        if (!new RegExp(route.src as string).test(path)) continue;
        if (route.has && !new RegExp(`^${route.has[0]!.value}$`).test(agent)) continue;
        Object.assign(headers, route.headers);
        if (route.continue) continue;
        if (route.status === 404) return { kind: 'not-found', page: route.dest, headers };
        return route.dest!.startsWith('/') ? { kind: 'spa', dest: route.dest, headers, afterFilesystem } : { kind: 'proxy', route, headers };
    }
    return { kind: 'not-found', headers };
}
const proxied = config.routes.filter((route) => route.dest && !route.dest.startsWith('/'));

describe('vercel config shape', () => {
    it('is vercel.ts only, with `routes` and none of the properties Vercel refuses to combine with it', () => {
        expect(existsSync(resolve(process.cwd(), 'vercel.json'))).toBe(false);
        expect(existsSync(resolve(process.cwd(), 'vercel.ts'))).toBe(true);
        expect(Array.isArray(config.routes)).toBe(true);
        for (const key of ['rewrites', 'redirects', 'headers', 'cleanUrls', 'trailingSlash']) expect((config as any)[key], key).toBeUndefined();
    });

    it('is valid for a Vite build (npm run build -> dist)', () => {
        expect(config.framework).toBe('vite');
        expect(config.buildCommand).toBe('npm run build');
        expect(config.outputDirectory).toBe('dist');
    });
});

describe('SPA fallback and caching (VER-01)', () => {
    it('serves every client route as index.html so a refresh on a deep link is not a 404', () => {
        for (const path of ['/jobs/12', '/employer', '/admin', '/forgot-password', '/saved']) {
            expect(resolveRequest(path), path).toMatchObject({ kind: 'spa', dest: '/app-shell.html' });
        }
    });

    it('serves real files as they are, ahead of the fallback', () => {
        for (const path of ['/index.html', '/manifest.json', '/favicon.ico', '/robots.txt']) expect(resolveRequest(path).kind, path).toBe('file');
    });

    it('never answers an API path with the HTML shell', () => {
        expect(resolveRequest('/api/v1/jobs').kind).toBe('proxy');
        expect(resolveRequest('/server/index.php').kind).toBe('not-found');
        expect(resolveRequest('/server/other.php').kind).toBe('not-found');
        expect(resolveRequest('/api').kind).toBe('not-found');
        expect(resolveRequest('/apiary').kind).toBe('not-found'); // not a client route either: only the exact path segments are reserved, and unknown addresses are 404
    });

    it('caches hashed assets for a year as immutable', () => {
        for (const path of ['/assets/index-abc123.js', '/assets/be-vietnam-pro-latin-400-normal-xyz.woff2']) {
            expect((resolveRequest(path).headers as any)['Cache-Control'], path).toBe('public, max-age=31536000, immutable');
        }
    });

    it('keeps the HTML shell revalidating, so a new deploy is picked up at once', () => {
        for (const path of ['/jobs', '/jobs/12']) expect((resolveRequest(path).headers as any)['Cache-Control'], path).toBe('public, max-age=0, must-revalidate');
    });

    it("sets no shell or asset cache header on API paths, so the API's own no-store is not overwritten", () => {
        for (const path of ['/api/v1/jobs']) expect(resolveRequest(path).headers, path).toEqual({});
    });
});

describe('real 404 status (UI-14)', () => {
    it('answers an address no route knows with status 404 and the shell (404.html), not 200', () => {
        for (const path of ['/nope', '/jobs/12/extra', '/jobz', '/some/deep/client/route', '/apiary', '/admin/users']) {
            expect(resolveRequest(path), path).toMatchObject({ kind: 'not-found', page: '/404.html' });
        }
    });
    it('still answers every client route, with or without a trailing slash, with the shell', () => {
        for (const path of [
            '/jobs/12',
            '/jobs/12/',
            '/viec-lam/frontend-developer-12',
            '/privacy',
            '/terms',
            '/saved',
            '/applications',
            '/account',
            '/overview',
            '/login',
            '/register',
            '/forgot-password',
            '/employer',
            '/admin',
            '/dashboard',
            '/home',
            '/privacy/',
        ]) {
            expect(resolveRequest(path), path).toMatchObject({ kind: 'spa', dest: '/app-shell.html' });
        }
    });
});

describe('API proxy (VER-03)', () => {
    it('forwards /api/* to an origin taken from the environment, never hard-coded', () => {
        expect(proxied.map((route) => route.dest)).toEqual(['$API_ORIGIN/api/$1', '$API_ORIGIN/seo/jobs/$1', '$API_ORIGIN/$1']);
        for (const route of proxied) expect(route.env).toEqual(['API_ORIGIN']);
        expect(JSON.stringify(config)).not.toMatch(/https?:\/\//);
    });

    it('does not proxy the SPA routes or the static files', () => {
        for (const path of ['/', '/jobs/12', '/employer', '/assets/index-abc123.js', '/apiary']) expect(resolveRequest(path).kind, path).not.toBe('proxy');
    });

    it('lists the proxies before everything else, so nothing shadows them', () => {
        expect(config.routes.slice(0, proxied.length)).toEqual(proxied);
    });

    it('sets the secret header from ORIGIN_SECRET on every proxied request, replacing anything the visitor sent', () => {
        expect(proxied).toHaveLength(3); // the API, the bot job page and the sitemaps
        for (const route of proxied) {
            expect(route.transforms).toEqual([{ type: 'request.headers', op: 'set', target: { key: 'x-origin-secret' }, args: '$ORIGIN_SECRET', env: ['ORIGIN_SECRET'] }]);
        }
    });

    it("tells Vercel's CDN not to cache proxied answers (an authenticated answer must never be shared)", () => {
        for (const route of proxied) expect(route.respectOriginCacheControl).toBe(false);
    });
});
