import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearSession, patchSession } from '../lib/auth';
import { mockFetch } from '../test/fetchMock';
import Settings from './Settings';

const sessions = [
    { id: 'a', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140', createdAt: '2026-12-01T00:00:00Z', current: true },
    { id: 'b', userAgent: 'Mozilla/5.0 (Android 15) Firefox/140', createdAt: '2026-12-02T00:00:00Z', current: false },
];

const show = () =>
    render(
        <MemoryRouter>
            <Settings />
        </MemoryRouter>,
    );

// FEAT-18: the page also reads the two-step sign-in state.
const twoFactor = {
    'GET /api/v1/me/reminders': { body: { deadlines: true, staleApplications: true } },
    'GET /api/v1/me/account/2fa': { body: { enabled: false, required: false, recoveryCodesLeft: 0 } },
};

beforeEach(() => patchSession({ role: 'user', email: 'an@example.com', name: 'An' }));
afterEach(() => {
    vi.unstubAllGlobals();
    clearSession();
});

it('reads the sessions once, not on every render', async () => {
    const calls = mockFetch({ ...twoFactor, 'GET /api/v1/me/account/sessions': { body: sessions } });
    show();
    await screen.findByRole('button', { name: 'Đăng xuất Firefox · Android' });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(calls.filter((call) => String(JSON.stringify(call)).includes('sessions'))).toHaveLength(1);
});

it('lists sessions and ends another one', async () => {
    const calls = mockFetch({ ...twoFactor, 'GET /api/v1/me/account/sessions': { body: sessions }, 'DELETE /api/v1/me/account/sessions/b': { status: 204 } });
    show();

    await userEvent.click(await screen.findByRole('button', { name: 'Đăng xuất Firefox · Android' }));

    expect(calls.some((call) => call.method === 'DELETE')).toBe(true);
});

it('does not send two different new passwords', async () => {
    const calls = mockFetch({ ...twoFactor, 'GET /api/v1/me/account/sessions': { body: [] } });
    show();

    await userEvent.type(screen.getByLabelText(/Mật khẩu hiện tại/), 'Password-123');
    await userEvent.type(screen.getByLabelText(/Mật khẩu mới \(/), 'Password-456');
    await userEvent.type(screen.getByLabelText(/Nhập lại mật khẩu mới/), 'Password-457');
    await userEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));

    expect(screen.getByRole('alert')).toHaveTextContent('không khớp');
    expect(calls.every((call) => call.method === 'GET')).toBe(true);
});
