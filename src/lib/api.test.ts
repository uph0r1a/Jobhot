import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSession, saveSession } from './auth';
import { rest, restDownload } from './api';
import { mockFetch, problem } from '../test/fetchMock';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('rest()', () => {
    it('sends the bearer token and drops empty query values', async () => {
        saveSession({ token: 'abc' });
        const calls = mockFetch({ 'GET /api/v1/employer/jobs': { body: { items: [] } } });

        const result = await rest('/employer/jobs', { query: { status: '', page: 2, q: undefined } });

        expect(result.ok).toBe(true);
        expect(calls[0]?.headers.get('Authorization')).toBe('Bearer abc');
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
        saveSession({ token: 'expired', role: 'admin' });
        mockFetch({ 'GET /api/v1/admin/stats': { status: 401 } });

        const result = await rest('/admin/stats');

        expect(result.status).toBe(401);
        expect(result.message).toMatch(/đăng nhập lại/);
        expect(getSession().isLoggedIn).toBe(false);
    });

    it('shows the reason and ends the session when the password was changed elsewhere (SEC-16)', async () => {
        saveSession({ token: 'old-session', role: 'employer' });
        mockFetch({ 'GET /api/v1/employer/summary': problem(401, 'Mật khẩu đã được thay đổi. Vui lòng đăng nhập lại.', 'auth.session_revoked') });

        const result = await rest('/employer/summary');

        expect(result.code).toBe('auth.session_revoked');
        expect(result.message).toBe('Mật khẩu đã được thay đổi. Vui lòng đăng nhập lại.');
        expect(getSession().isLoggedIn).toBe(false);
    });

    it('does not clear a session on a 403, which is "signed in but not allowed"', async () => {
        saveSession({ token: 'valid', role: 'user' });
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
        saveSession({ token: 'abc' });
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
});
