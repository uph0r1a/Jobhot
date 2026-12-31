// FEAT-25: offline shell, built to /sw.js (vite.config.ts). Only the app's shell and build files are cached; API answers and anything personal never are.

/** The public pages' scripts and styles, written in front of this file by the build. */
declare const BUILD_FILES: string[];

interface WorkerEvent {
    waitUntil: (work: Promise<unknown>) => void;
    respondWith: (response: Promise<Response | undefined>) => void;
    request: Request;
    data: { json: () => unknown } | null;
    notification: { close: () => void; data: unknown };
}
interface WindowClient {
    url: string;
    focus: () => Promise<unknown>;
    navigate: (url: string) => Promise<unknown>;
}
const worker = self as unknown as {
    location: Location;
    skipWaiting: () => Promise<void>;
    clients: {
        claim: () => Promise<void>;
        matchAll: (options: { type: 'window' }) => Promise<WindowClient[]>;
        openWindow: (url: string) => Promise<unknown>;
    };
    registration: { showNotification: (title: string, options: { body: string; tag: string; icon: string; data: string }) => Promise<void> };
    addEventListener: (type: string, listener: (event: WorkerEvent) => void) => void;
};

const CACHE = 'jobhot-shell-v1';
// The empty page scripts/prerender.ts writes for client routes.
const SHELL = '/app-shell.html';
const MAX_FILES = 200;
// ignoreVary: these files are the same whoever asks, and some hosts send Vary: Origin.
const ANYONE = { ignoreVary: true };

worker.addEventListener('install', (event) => {
    event.waitUntil(
        (async () => {
            const cache = await caches.open(CACHE);
            const response = await fetch(SHELL, { cache: 'reload' });
            if (!response.ok) throw new Error('shell unavailable');
            const html = await response.clone().text();
            await cache.put(SHELL, response);
            await cache.addAll([...new Set([...(html.match(/\/(?:assets\/[^"']+|theme-init\.js)/g) ?? []), ...BUILD_FILES])]);
            await worker.skipWaiting();
        })(),
    );
});

worker.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            for (const name of await caches.keys()) if (name.startsWith('jobhot-') && name !== CACHE) await caches.delete(name);
            await worker.clients.claim();
        })(),
    );
});

const page = async (request: Request) => {
    try {
        return await fetch(request);
    } catch (error) {
        const shell = await (await caches.open(CACHE)).match(SHELL, ANYONE);
        if (shell) return shell;
        throw error;
    }
};

const asset = async (request: Request) => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request, ANYONE);
    if (hit) return hit;
    const response = await fetch(request);
    if (response.ok) {
        await cache.put(request, response.clone());
        // Oldest first, so files of past deploys drop out.
        const files = (await cache.keys()).filter((key) => key.url.includes('/assets/'));
        for (const old of files.slice(0, Math.max(0, files.length - MAX_FILES))) await cache.delete(old);
    }
    return response;
};

worker.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== worker.location.origin || url.pathname.startsWith('/api/')) return;
    if (request.mode === 'navigate') event.respondWith(page(request));
    else if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request));
    // Not fingerprinted, so the network comes first.
    else if (url.pathname === '/theme-init.js') event.respondWith(fetch(request).catch(() => caches.match(request, ANYONE)));
});

// NEW-225: what the API sends (PushSender.cs). A push must always show something, or the browser shows its own warning.
worker.addEventListener('push', (event) => {
    let message: { title?: string; body?: string; url?: string; tag?: string } = {};
    try {
        message = (event.data?.json() ?? {}) as typeof message;
    } catch {
        // not JSON: show the generic notice
    }
    event.waitUntil(
        worker.registration.showNotification(message.title ?? 'JobHot', {
            body: message.body ?? '',
            tag: message.tag ?? 'jobhot',
            icon: '/icon-192.png',
            data: message.url ?? '/applications',
        }),
    );
});

worker.addEventListener('notificationclick', (event) => {
    event.notification.close();
    // Only addresses of this site are opened.
    const target = new URL(typeof event.notification.data === 'string' ? event.notification.data : '/', worker.location.origin);
    if (target.origin !== worker.location.origin) return;
    event.waitUntil(
        (async () => {
            const [open] = await worker.clients.matchAll({ type: 'window' });
            if (!open) return worker.clients.openWindow(target.href);
            await open.focus();
            // navigate() is refused for a window this worker does not control yet.
            return open.navigate(target.href).catch(() => worker.clients.openWindow(target.href));
        })(),
    );
});
