import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSession, saveSession } from './auth';
import { rest, restAll, restDownload } from './api';
import { mockFetch, paged, problem } from '../test/fetchMock';
import { z } from './zod';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('rest()', () => {
    it('sends the session cookie and the client header, never an Authorization header, and drops empty query values', async () => {
        saveSession({ role: 'user' });
        const calls = mockFetch({ 'GET /api/v1/employer/jobs': { body: { items: [] } } });

        const result = await rest('/employer/jobs', { query: { status: '', page: 2, q: undefined } });

        expect(result.ok).toBe(true);
        expect(calls[0]?.headers.get('Authorization')).toBeNull();
        expect(calls[0]?.headers.get('X-JobHot-Client')).toBe('web');
        expect(calls[0]?.credentials).toBe('include');
        expect(calls[0]?.query.toString()).toBe('page=2');
    });

    it('reads RFC 7807 problems into message and code', async () => {
        mockFetch({ 'DELETE /api/v1/employer/jobs/5': problem(409, 'Không thể xóa tin đã có ứng viên.', 'job.has_applications') });

        const result = await rest('/employer/jobs/5', { method: 'DELETE' });

        expect(result.ok).toBe(false);
        expect(result.status).toBe(409);
        expect(result.code).toBe('job.has_applications');
        expect(result.message).toBe('Không thể xóa tin đã có ứng viên.');
    });

    it('clears the stored session when the token is rejected (401)', async () => {
        saveSession({ role: 'admin' });
        mockFetch({ 'GET /api/v1/admin/stats': { status: 401 } });

        const result = await rest('/admin/stats');

        expect(result.status).toBe(401);
        expect(result.message).toMatch(/đăng nhập lại/);
        expect(getSession().isLoggedIn).toBe(false);
    });

    it('shows the reason and ends the session when the password was changed elsewhere (SEC-16)', async () => {
        saveSession({ role: 'employer' });
        mockFetch({ 'GET /api/v1/employer/summary': problem(401, 'Mật khẩu đã được thay đổi. Vui lòng đăng nhập lại.', 'auth.session_revoked') });

        const result = await rest('/employer/summary');

        expect(result.code).toBe('auth.session_revoked');
        expect(result.message).toBe('Mật khẩu đã được thay đổi. Vui lòng đăng nhập lại.');
        expect(getSession().isLoggedIn).toBe(false);
    });

    it('does not clear a session on a 403, which is "signed in but not allowed"', async () => {
        saveSession({ role: 'user' });
        mockFetch({ 'GET /api/v1/admin/stats': { status: 403 } });

        await rest('/admin/stats');

        expect(getSession().isLoggedIn).toBe(true);
    });

    it('reports a network failure without throwing', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.reject(new TypeError('offline'))),
        );

        const result = await rest('/employer/summary');

        expect(result.ok).toBe(false);
        expect(result.networkError).toBe(true);
    });
});

describe('restDownload()', () => {
    it('returns the file and the name from Content-Disposition', async () => {
        saveSession({ role: 'user' });
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('PDF', { headers: { 'Content-Disposition': "attachment; filename=cv.pdf; filename*=UTF-8''CV%20An.pdf" } }))),
        );

        const result = await restDownload('/employer/applications/3/cv');

        expect(result.ok).toBe(true);
        expect(result.fileName).toBe('CV An.pdf');
    });

    it('turns an error response into a message', async () => {
        mockFetch({ 'GET /api/v1/employer/applications/3/cv': problem(404, 'Ứng viên chưa tải CV lên.', 'cv.not_available') });

        const result = await restDownload('/employer/applications/3/cv');

        expect(result.ok).toBe(false);
        expect(result.message).toBe('Ứng viên chưa tải CV lên.');
    });

    describe('restAll (API-01)', () => {
        it('follows total page by page, 100 at a time, and returns every row in order', async () => {
            const calls = mockFetch({
                'GET /api/v1/things': (request) => (request.query.get('page') === '1' ? paged([1, 2], { total: 3, pageSize: 100 }) : paged([3], { total: 3, page: 2, pageSize: 100 })),
            });

            const result = await restAll('/things', z.number());

            expect(result).toMatchObject({ ok: true, data: [1, 2, 3] });
            expect(calls.map((call) => [call.query.get('page'), call.query.get('pageSize')])).toEqual([
                ['1', '100'],
                ['2', '100'],
            ]);
        });

        it('makes one request when the first page holds everything, and none past an empty page', async () => {
            const one = mockFetch({ 'GET /api/v1/things': paged([1, 2], { total: 2 }) });
            expect((await restAll('/things', z.number())).data).toEqual([1, 2]);
            expect(one).toHaveLength(1);

            const lying = mockFetch({ 'GET /api/v1/things': paged<number>([], { total: 9 }) });
            expect((await restAll('/things', z.number())).data).toEqual([]);
            expect(lying).toHaveLength(1);
        });

        it('stops at the first failed page and returns that failure with no data', async () => {
            mockFetch({ 'GET /api/v1/things': (request) => (request.query.get('page') === '1' ? paged([1], { total: 5 }) : problem(500, 'hỏng', 'x')) });
            const result = await restAll('/things', z.number());

            expect(result.ok).toBe(false);
            expect(result.data).toBeUndefined();
        });

        it('stops after 20 pages even if the server keeps saying there are more', async () => {
            const calls = mockFetch({ 'GET /api/v1/things': () => paged([1], { total: 1_000_000 }) });

            const result = await restAll('/things', z.number());

            expect(calls).toHaveLength(20);
            expect(result.data).toHaveLength(20);
        });
    });
});

// NEW-162: with no API behind the address, the SPA fallback answers 200 with index.html. That is not a saved write.
describe('rest() — a successful status without the expected body', () => {
    const answer = (status: number, body: string | null, type = 'application/json') =>
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(body, { status, headers: { 'Content-Type': type } }))),
        );

    it.each([
        ['the SPA fallback page', '<!doctype html><html><body><div id="root"></div></body></html>', 'text/html'],
        ['cut-off JSON', '{"id":1', 'application/json'],
        ['an empty 200', '', 'text/plain'],
    ])('fails a write answered with %s', async (_, body, type) => {
        answer(200, body, type);

        const result = await rest('/contact', { method: 'POST', body: {} });

        expect(result).toMatchObject({ ok: false, data: undefined, code: 'response.invalid', status: 200, message: 'Phản hồi không hợp lệ.' });
    });

    it('accepts a JSON answer', async () => {
        answer(200, '{"id":1}');

        expect(await rest('/contact', { method: 'POST', body: {} })).toMatchObject({ ok: true, data: { id: 1 } });
    });

    it.each([201, 202, 204])('accepts an intentionally empty %i', async (status) => {
        answer(status, null);

        expect(await rest('/contact', { method: 'POST', body: {} })).toMatchObject({ ok: true, data: undefined, status });
    });
});
