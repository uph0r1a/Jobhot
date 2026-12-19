import { vi } from 'vitest';

export interface MockRequest {
    method: string;
    path: string;
    query: URLSearchParams;
    body: unknown;
    headers: Headers;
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
                body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
                headers: new Headers(init?.headers),
            };
            calls.push(request);

            const handler = routes[key];
            if (!handler) return Promise.reject(new Error(`Unexpected request: ${key}`));

            const reply = typeof handler === 'function' ? handler(request) : handler;
            const status = reply.status ?? 200;
            const text = reply.body === undefined ? '' : JSON.stringify(reply.body);
            return Promise.resolve(new Response(status === 204 ? null : text, { status, headers: { 'Content-Type': 'application/json' } }));
        }),
    );

    return calls;
};

export const problem = (status: number, detail: string, code: string): MockReply => ({ status, body: { detail, code, status } });
