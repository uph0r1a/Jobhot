import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSession, patchSession, restoreSession, saveSession, signOut } from './auth';
import PrivateRoute from '../routes/PrivateRoute';
import { mockFetch } from '../test/fetchMock';

afterEach(() => {
    vi.unstubAllGlobals();
});

const stored = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => [localStorage.key(i)!, localStorage.getItem(localStorage.key(i)!)]));

describe('session storage (SEC-10)', () => {
    it('keeps the user in memory and writes no token, name, e-mail, role or avatar to localStorage', () => {
        saveSession({ role: 'user', name: 'An Nguyễn', email: 'an@example.com', avatar: '/api/v1/avatars/abc', rememberMe: true });

        expect(getSession()).toMatchObject({ isLoggedIn: true, role: 'user', name: 'An Nguyễn', email: 'an@example.com', avatar: '/api/v1/avatars/abc', rememberMe: true });
        expect(stored()).toEqual({ rememberMe: 'true', signedIn: '1' });
    });

    it('patchSession edits the in-memory user and clears a field set to an empty value', () => {
        saveSession({ role: 'employer', name: 'Cty A', company: 'A' });
        patchSession({ name: 'Cty B', company: '' });

        expect(getSession()).toMatchObject({ name: 'Cty B', company: null });
        expect(stored()).toEqual({ signedIn: '1' });
    });
});

describe('restoreSession()', () => {
    it('does not call the API when no sign-in was made in this browser', async () => {
        const calls = mockFetch({});

        await restoreSession();

        expect(calls).toHaveLength(0);
        expect(getSession()).toMatchObject({ isLoggedIn: false, ready: true });
    });

    it('asks GET /me with the cookie and fills the session from the answer', async () => {
        localStorage.setItem('signedIn', '1');
        const calls = mockFetch({ 'GET /api/v1/me': { body: { id: 7, name: 'Bình', email: 'binh@example.com', role: 'employer', industry: null, company: 'Cty B', avatar: null } } });

        await restoreSession();

        expect(calls[0]?.credentials).toBe('include');
        expect(calls[0]?.headers.get('X-JobHot-Client')).toBe('web');
        expect(getSession()).toMatchObject({ isLoggedIn: true, ready: true, role: 'employer', name: 'Bình', company: 'Cty B' });
        expect(stored()).toEqual({ signedIn: '1' });
    });

    it('signs the visitor out and drops the hint when the cookie is expired (401)', async () => {
        localStorage.setItem('signedIn', '1');
        mockFetch({ 'GET /api/v1/me': { status: 401 } });

        await restoreSession();

        expect(getSession()).toMatchObject({ isLoggedIn: false, ready: true });
        expect(stored()).toEqual({});
    });

    it('treats a network failure as signed out instead of blocking the site', async () => {
        localStorage.setItem('signedIn', '1');
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.reject(new TypeError('offline'))),
        );

        await restoreSession();

        expect(getSession()).toMatchObject({ isLoggedIn: false, ready: true });
    });

    it('a private route shows no page and does not redirect while the answer is pending, then lets the signed-in user in', async () => {
        localStorage.setItem('signedIn', '1');
        let answer: (response: Response) => void = () => undefined;
        vi.stubGlobal(
            'fetch',
            vi.fn(
                () =>
                    new Promise<Response>((resolve) => {
                        answer = resolve;
                    }),
            ),
        );

        const pending = restoreSession();
        render(
            <MemoryRouter initialEntries={['/employer']}>
                <Routes>
                    <Route path="/login" element={<p>login page</p>} />
                    <Route
                        path="/employer"
                        element={
                            <PrivateRoute allowedRoles={['employer']}>
                                <p>employer page</p>
                            </PrivateRoute>
                        }
                    />
                </Routes>
            </MemoryRouter>,
        );

        expect(screen.queryByText('login page')).toBeNull();
        expect(screen.queryByText('employer page')).toBeNull();
        expect(screen.getByRole('status')).toBeInTheDocument();

        answer(new Response(JSON.stringify({ id: 1, name: 'B', email: 'b@example.com', role: 'employer', industry: null, company: null, avatar: null }), { status: 200 }));
        await pending;

        await waitFor(() => expect(screen.getByText('employer page')).toBeInTheDocument());
    });
});

describe('signOut()', () => {
    it('asks the API to clear the cookie, with the client header, and forgets the user at once', () => {
        saveSession({ role: 'user', name: 'An', rememberMe: true });
        const calls = mockFetch({ 'POST /api/v1/auth/logout': { status: 204 } });

        signOut();

        expect(calls[0]?.method).toBe('POST');
        expect(calls[0]?.credentials).toBe('include');
        expect(calls[0]?.headers.get('X-JobHot-Client')).toBe('web');
        expect(getSession().isLoggedIn).toBe(false);
        expect(stored()).toEqual({});
    });

    it('still signs out when the server cannot be reached', () => {
        saveSession({ role: 'user' });
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.reject(new TypeError('offline'))),
        );

        signOut();

        expect(getSession().isLoggedIn).toBe(false);
    });
});
