// NEW-225: the service worker's push and notificationclick handlers, run against a fake worker scope (headless Chromium refuses notification permission).
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const code = stripTypeScriptTypes(readFileSync('src/sw.ts', 'utf8'));

const load = (windows: unknown[] = []) => {
    const listeners: Record<string, (event: unknown) => void> = {};
    const worker = {
        location: new URL('https://jobhot.vn/sw.js'),
        addEventListener: (type: string, listener: (event: unknown) => void) => void (listeners[type] = listener),
        registration: { showNotification: vi.fn(async () => {}) },
        clients: { matchAll: vi.fn(async () => windows), openWindow: vi.fn(async () => {}) },
    };
    new Function('self', 'BUILD_FILES', code)(worker, []);
    const send = async (type: string, event: object) => {
        let work: Promise<unknown> = Promise.resolve();
        listeners[type]!({ ...event, waitUntil: (p: Promise<unknown>) => (work = p) });
        await work;
    };
    return { worker, send };
};
const click = (data: unknown) => ({ notification: { close: vi.fn(), data } });

describe('service worker notifications (NEW-225)', () => {
    it('shows what the API sent', async () => {
        const { worker, send } = load();
        await send('push', { data: { json: () => ({ title: 'T', body: 'B', url: '/applications', tag: 'a1' }) } });
        expect(worker.registration.showNotification).toHaveBeenCalledWith('T', { body: 'B', tag: 'a1', icon: '/icon-192.png', data: '/applications' });
    });

    it('still shows a notice for an unreadable message', async () => {
        const { worker, send } = load();
        await send('push', {
            data: {
                json: () => {
                    throw new Error('not json');
                },
            },
        });
        expect(worker.registration.showNotification).toHaveBeenCalledWith('JobHot', expect.objectContaining({ data: '/applications' }));
    });

    it('opens the page, or reuses an open window', async () => {
        const closed = load();
        await closed.send('notificationclick', click('/applications'));
        expect(closed.worker.clients.openWindow).toHaveBeenCalledWith('https://jobhot.vn/applications');

        const window = { focus: vi.fn(async () => {}), navigate: vi.fn(async () => {}) };
        const open = load([window]);
        await open.send('notificationclick', click('/applications'));
        expect(window.navigate).toHaveBeenCalledWith('https://jobhot.vn/applications');
        expect(open.worker.clients.openWindow).not.toHaveBeenCalled();
    });

    it('never opens another site', async () => {
        const { worker, send } = load();
        await send('notificationclick', click('https://evil.test/'));
        expect(worker.clients.openWindow).not.toHaveBeenCalled();
    });
});
