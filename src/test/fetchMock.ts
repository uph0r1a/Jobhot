import { vi } from 'vitest';
import { searchReply } from './searchReply';
import type { JobDto } from '../types/rest';

export interface MockRequest {
    method: string;
    path: string;
    query: URLSearchParams;
    body: unknown;
    headers: Headers;
    credentials: RequestCredentials | undefined;
}

export interface MockReply {
    status?: number;
    body?: unknown;
}

type Handler = MockReply | ((request: MockRequest) => MockReply);

/**
 * Replaces `fetch` with a route table keyed `"METHOD /path"` (query string ignored). Unmatched requests fail the test loudly. Returns the recorded calls.
 */
export const mockFetch = (routes: Record<string, Handler>) => {
    const calls: MockRequest[] = [];

    vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(String(input), 'http://localhost');
            const method = (init?.method ?? 'GET').toUpperCase();
            const key = `${method} ${url.pathname}`;

            const request: MockRequest = {
                method,
                path: url.pathname,
                query: url.searchParams,
                // JSON bodies are parsed; an upload (API-06) is recorded as the FormData itself.
                body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : init?.body instanceof FormData ? init.body : undefined,
                headers: new Headers(init?.headers),
                credentials: init?.credentials,
            };
            // Asked by the verification notice on several pages (FEAT-05); a test that cares gives its own route.
            if (key === 'GET /api/v1/email-verification' && !routes[key]) return Promise.resolve(new Response('{"required":false}', { headers: { 'Content-Type': 'application/json' } }));
            // The job form's option lists (BUG-12): background, and the forms have a built-in copy.
            if (key === 'GET /api/v1/lookups/job-options' && !routes[key]) return Promise.resolve(new Response('{}', { status: 404 }));
            // The industry list (BUG-13): background too.
            if (key === 'GET /api/v1/categories' && !routes[key]) return Promise.resolve(new Response('{}', { status: 404 }));
            calls.push(request);

            const listed = routes['GET /api/v1/jobs'];
            const handler: Handler | undefined =
                routes[key] ??
                (key === 'GET /api/v1/jobs/search' && listed
                    ? (incoming) => {
                          const source = typeof listed === 'function' ? listed(incoming) : listed;
                          return (source.status ?? 200) >= 400 ? source : { body: searchReply((source.body as { items: JobDto[] }).items, incoming.query) };
                      }
                    : undefined);
            if (!handler) return Promise.reject(new Error(`Unexpected request: ${key}`));

            const reply = typeof handler === 'function' ? handler(request) : handler;
            const status = reply.status ?? 200;
            const text = reply.body === undefined ? '' : JSON.stringify(reply.body);
            return Promise.resolve(new Response(status === 204 ? null : text, { status, headers: { 'Content-Type': 'application/json' } }));
        }),
    );

    return calls;
};

/** A paged list answer (`{ items, page, pageSize, total }`, API-01); `total` defaults to the number of items given. */
export const paged = <T>(items: T[], { total = items.length, page = 1, pageSize = 50 }: { total?: number; page?: number; pageSize?: number } = {}): MockReply => ({
    body: { items, page, pageSize, total },
});

export const problem = (status: number, detail: string, code: string): MockReply => ({ status, body: { detail, code, status } });
