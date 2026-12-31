import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useRest } from './useRest';
import { mockFetch, problem } from '../test/fetchMock';
import { z } from '../lib/zod';

// Module constants: the hook re-fetches when its schema object changes.
const numbered = z.object({ n: z.number() });
const paged = z.object({ page: z.number() });
const flagged = z.object({ ok: z.boolean() });

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('useRest', () => {
    it('loads data, then settles', async () => {
        mockFetch({ 'GET /api/v1/thing': { body: { n: 1 } } });

        const { result } = renderHook(() => useRest('/thing', numbered));
        expect(result.current.loading).toBe(true);

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.data).toEqual({ n: 1 });
        expect(result.current.error).toBe('');
    });

    it('keeps the previous page while the next one loads, and refetches on query change', async () => {
        const calls = mockFetch({ 'GET /api/v1/list': (request) => ({ body: { page: Number(request.query.get('page')) } }) });

        const { result, rerender } = renderHook(({ page }) => useRest('/list', paged, { page }), { initialProps: { page: 1 } });
        await waitFor(() => expect(result.current.data).toEqual({ page: 1 }));

        rerender({ page: 2 });
        expect(result.current.loading).toBe(true);
        expect(result.current.data).toEqual({ page: 1 });

        await waitFor(() => expect(result.current.data).toEqual({ page: 2 }));
        expect(calls).toHaveLength(2);
    });

    it('reports the failure of the current request but keeps the last good data', async () => {
        let fail = false;
        mockFetch({ 'GET /api/v1/x': () => (fail ? problem(500, 'Máy chủ lỗi', 'x') : { body: { ok: true } }) });

        const { result } = renderHook(() => useRest('/x', flagged));
        await waitFor(() => expect(result.current.data).toEqual({ ok: true }));

        fail = true;
        act(() => result.current.reload());
        await waitFor(() => expect(result.current.error).toBe('Máy chủ lỗi'));
        expect(result.current.data).toEqual({ ok: true });
    });

    it('ignores a slow answer that arrives after a newer request was made', async () => {
        const resolvers: Array<(body: unknown) => void> = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(
                () =>
                    new Promise<Response>((resolve) => {
                        resolvers.push((body) => resolve(new Response(JSON.stringify(body))));
                    }),
            ),
        );

        const { result, rerender } = renderHook(({ page }) => useRest('/list', paged, { page }), { initialProps: { page: 1 } });
        rerender({ page: 2 });
        await waitFor(() => expect(resolvers).toHaveLength(2));

        resolvers[1]?.({ page: 2 });
        await waitFor(() => expect(result.current.data).toEqual({ page: 2 }));

        resolvers[0]?.({ page: 1 }); // the first, slower answer finally arrives
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(result.current.data).toEqual({ page: 2 });
    });

    it('stays idle for a null path', () => {
        const calls = mockFetch({});

        const { result } = renderHook(() => useRest(null, z.unknown()));

        expect(result.current.loading).toBe(false);
        expect(calls).toHaveLength(0);
    });

    it('reports an answer that does not fit the schema as an error', async () => {
        mockFetch({ 'GET /api/v1/thing': { body: { n: 'one' } } });

        const { result } = renderHook(() => useRest('/thing', numbered));

        await waitFor(() => expect(result.current.error).toBe('Phản hồi không hợp lệ.'));
        expect(result.current.data).toBeUndefined();
    });
});
