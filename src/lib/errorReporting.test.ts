import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetConsent, setConsent } from './consent';
import { installErrorReporting, MAX_REPORTS_PER_PAGE, parseStack, reportError, resetErrorReporting, toReport } from './errorReporting';

const CHROME_STACK = `TypeError: x is not a function
    at render (https://jobhot.test/assets/index-abc123.js?v=9:10:20)
    at https://jobhot.test/assets/vendor.js:3:4`;
const FIREFOX_STACK = `render@https://jobhot.test/assets/index-abc123.js:10:20
@https://jobhot.test/assets/vendor.js?x=1:3:4`;

describe('parseStack', () => {
    it('reads Chrome frames, drops origin and query, keeps function, line and column', () => {
        expect(parseStack(CHROME_STACK)).toEqual([
            { function: 'render', file: 'index-abc123.js', line: 10, column: 20 },
            { function: '?', file: 'vendor.js', line: 3, column: 4 },
        ]);
    });
    it('reads Firefox and Safari frames', () => {
        expect(parseStack(FIREFOX_STACK)).toEqual([
            { function: 'render', file: 'index-abc123.js', line: 10, column: 20 },
            { function: '?', file: 'vendor.js', line: 3, column: 4 },
        ]);
    });
    it('returns nothing for an empty or unrecognised stack and caps the depth', () => {
        expect(parseStack(undefined)).toEqual([]);
        expect(parseStack('no frames here')).toEqual([]);
        const deep = Array.from({ length: 80 }, (_, i) => `    at f${i} (https://a.test/a.js:${i + 1}:1)`).join('\n');
        expect(parseStack(deep)).toHaveLength(30);
    });
});

describe('toReport', () => {
    it('carries message, type, path and frames and nothing else', () => {
        const error = new TypeError('x is not a function');
        error.stack = CHROME_STACK;
        const report = toReport(error, '/jobs/12');
        expect(Object.keys(report).sort()).toEqual(['frames', 'message', 'path', 'type']);
        expect(report).toMatchObject({ type: 'TypeError', message: 'x is not a function', path: '/jobs/12' });
    });
    it('handles a thrown string, something else, and a very long message', () => {
        expect(toReport('plain text', '/').type).toBe('NonError');
        expect(toReport({ a: 1 }, '/').message).toBe('Unknown error');
        expect(toReport(new Error('x'.repeat(1000)), '/').message).toHaveLength(300);
    });
});

describe('reportError', () => {
    const fetchMock = vi.fn();
    beforeEach(() => {
        resetErrorReporting();
        localStorage.clear();
        resetConsent();
        setConsent(true);
        fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
        vi.stubGlobal('fetch', fetchMock);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        localStorage.clear();
        resetConsent();
    });

    it('sends nothing until the visitor agreed (UI-14), and nothing after they said no', () => {
        localStorage.clear();
        resetConsent();
        reportError(new Error('before any answer'));
        setConsent(false);
        reportError(new Error('after no'));
        expect(fetchMock).not.toHaveBeenCalled();
        setConsent(true);
        reportError(new Error('after yes'));
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('posts JSON to the API without credentials and never to another address', () => {
        reportError(new Error('boom'));
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('/api/v1/client-errors');
        expect(init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit' });
        expect(JSON.parse(init.body as string)).toMatchObject({ message: 'boom', type: 'Error' });
    });
    it('sends the page path without query string', () => {
        window.history.replaceState({}, '', '/jobs/5?token=secret#x');
        reportError(new Error('boom'));
        const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string) as { path: string };
        expect(body.path).toBe('/jobs/5');
        expect(JSON.stringify(body)).not.toContain('secret');
        window.history.replaceState({}, '', '/');
    });
    it('reports the same error once and stops after the per-page cap', () => {
        const same = new Error('same');
        reportError(same);
        reportError(same);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        for (let i = 0; i < 20; i += 1) reportError(new Error(`different ${i}`));
        expect(fetchMock).toHaveBeenCalledTimes(MAX_REPORTS_PER_PAGE);
    });
    it('never throws, whether fetch throws or rejects', async () => {
        fetchMock.mockImplementationOnce(() => {
            throw new Error('offline');
        });
        expect(() => reportError(new Error('a'))).not.toThrow();
        fetchMock.mockRejectedValueOnce(new Error('network'));
        expect(() => reportError(new Error('b'))).not.toThrow();
        await Promise.resolve();
    });
    it('is wired to window error and unhandledrejection events', () => {
        installErrorReporting(window);
        window.dispatchEvent(new ErrorEvent('error', { error: new Error('from window'), message: 'from window' }));
        const rejection = new Event('unhandledrejection') as Event & { reason?: unknown };
        rejection.reason = new Error('from promise');
        window.dispatchEvent(rejection);
        const messages = fetchMock.mock.calls.map((c) => (JSON.parse((c as [string, RequestInit])[1].body as string) as { message: string }).message);
        expect(messages).toEqual(['from window', 'from promise']);
    });
});
