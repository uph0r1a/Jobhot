import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AppProviders, { useLoginPrompt } from '../providers/AppProviders';
import Login from './Login';
import Register from './Register';
import { mockFetch } from '../test/fetchMock';

/** Any page that is not a sign-in page: shows its address, and offers the login prompt as a job page does. */
const Elsewhere = () => {
    const { pathname, search } = useLocation();
    const requireLogin = useLoginPrompt();
    return (
        <>
            <p data-testid="at">{pathname + search}</p>
            <button type="button" onClick={() => requireLogin('để ứng tuyển')}>
                Ứng tuyển
            </button>
        </>
    );
};

const api = () =>
    mockFetch({
        'POST /api/v1/auth/register': { status: 201 },
        'POST /api/v1/auth/login': {
            body: { accessToken: null, tokenType: 'Bearer', expiresIn: 3600, user: { id: 1, role: 'user', name: 'An', email: 'an@example.com', industry: null, company: null, avatar: null } },
        },
    });

const start = (entry: string | { pathname: string; state: unknown }) =>
    render(
        <MemoryRouter initialEntries={[entry]}>
            <AppProviders>
                <Routes>
                    <Route path="/login" element={<Login />} />
                    <Route path="/register" element={<Register />} />
                    <Route path="*" element={<Elsewhere />} />
                </Routes>
            </AppProviders>
        </MemoryRouter>,
    );

const signUp = async () => {
    await userEvent.type(screen.getByLabelText(/^Họ và tên/), 'Nguyễn Văn An');
    await userEvent.type(screen.getByLabelText(/^Email/), 'an@example.com');
    await userEvent.type(screen.getByLabelText(/^Mật khẩu \*/), 'mat-khau-1');
    await userEvent.type(screen.getByLabelText(/^Xác nhận mật khẩu/), 'mat-khau-1');
    await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
    await userEvent.click(await screen.findByLabelText(/Người tìm việc/));
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Hoàn tất đăng ký' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Đăng nhập ngay' }));
};

const signIn = async () => {
    await userEvent.type(screen.getByLabelText(/^Email/), 'an@example.com');
    await userEvent.type(screen.getByLabelText(/^Mật khẩu/), 'mat-khau-1');
    await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
};

const JOB = '/jobs/7?keyword=k%E1%BA%BF+to%C3%A1n&page=2';
const writes = (calls: ReturnType<typeof api>) => calls.filter((call) => call.method !== 'GET').map((call) => call.path);

afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
});

describe('coming back after signing up from the login prompt (NEW-168)', () => {
    it('returns to the job, query and all, and does not apply to it', async () => {
        const calls = api();
        start(JOB);
        await userEvent.click(screen.getByRole('button', { name: 'Ứng tuyển' }));
        await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản mới' }));
        await signUp();
        await signIn();

        expect(await screen.findByTestId('at')).toHaveTextContent(JOB);
        expect(writes(calls)).toEqual(['/api/v1/auth/register', '/api/v1/auth/login']);
    });

    it.each([
        ['there was no destination', null],
        ['the destination is another site', { from: '//evil.example/x' }],
    ])('goes to the job list, the seeker’s home, when %s', async (_, state) => {
        api();
        start({ pathname: '/register', state });
        await signUp();
        await signIn();

        expect(await screen.findByTestId('at')).toHaveTextContent(/^\/jobs$/);
    });

    it.each([
        ['register to sign-in', '/register', 'Đăng nhập'],
        ['sign-in to register and back', '/login', 'Đăng ký ngay'],
    ])('keeps the destination when the person switches from %s', async (_, pathname, link) => {
        api();
        start({ pathname, state: { from: JOB } });
        await userEvent.click(screen.getByRole('link', { name: link }));
        if (pathname === '/login') await userEvent.click(screen.getByRole('link', { name: 'Đăng nhập' }));
        await signIn();

        expect(await screen.findByTestId('at')).toHaveTextContent(JOB);
    });

    it('returns after an outside sign-in too, which reloads the app', async () => {
        mockFetch({ 'GET /api/v1/me': { body: { id: 1, role: 'user', name: 'An', email: 'an@example.com', industry: null, company: null, avatar: null } } });
        sessionStorage.setItem('jobhot.returnTo', JOB);
        start('/login?external=ok');

        expect(await screen.findByTestId('at')).toHaveTextContent(JOB);
        expect(sessionStorage.getItem('jobhot.returnTo')).toBeNull();
    });
});
