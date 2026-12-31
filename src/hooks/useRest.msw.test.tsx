import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { delay, http, HttpResponse, startMswServer } from '../test/msw';
import { z } from '../lib/zod';
import { useRest } from './useRest';

const schema = z.object({ name: z.string() });
const server = startMswServer();

describe('useRest over the network layer (PRAC-17)', () => {
    it('sends the query and returns the answer', async () => {
        server.use(http.get('*/api/v1/thing', ({ request }) => HttpResponse.json({ name: new URL(request.url).searchParams.get('q') })));
        const { result } = renderHook(() => useRest('/thing', schema, { q: 'abc' }));
        await waitFor(() => expect(result.current.data).toEqual({ name: 'abc' }));
        expect(result.current.error).toBe('');
    });

    it('reports a server failure and recovers on reload', async () => {
        server.use(http.get('*/api/v1/thing', () => HttpResponse.json({ status: 500, detail: 'Hỏng' }, { status: 500 }), { once: true }));
        server.use(http.get('*/api/v1/other', () => HttpResponse.json({})));
        const { result } = renderHook(() => useRest('/thing', schema));
        await waitFor(() => expect(result.current.error).not.toBe(''));
        server.use(http.get('*/api/v1/thing', () => HttpResponse.json({ name: 'ok' })));
        act(() => result.current.reload());
        await waitFor(() => expect(result.current.data?.name).toBe('ok'));
    });

    it('ignores the late answer of a request that was replaced', async () => {
        server.use(
            http.get('*/api/v1/slow', async () => {
                await delay(80);
                return HttpResponse.json({ name: 'old' });
            }),
            http.get('*/api/v1/fast', () => HttpResponse.json({ name: 'new' })),
        );
        const { result, rerender } = renderHook(({ path }) => useRest(path, schema), { initialProps: { path: '/slow' } });
        rerender({ path: '/fast' });
        await waitFor(() => expect(result.current.data?.name).toBe('new'));
        await new Promise((resolve) => setTimeout(resolve, 150));
        expect(result.current.data?.name).toBe('new');
    });
});
