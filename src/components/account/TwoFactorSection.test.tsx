import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TwoFactorSection from './TwoFactorSection';
import ExternalSignInResult from '../auth/ExternalSignInResult';
import Login from '../../pages/Login';
import { clearSession, getSession } from '../../lib/auth';

// FEAT-18: the two front-end flows. The API itself is exercised by backend/tests/e2e/signin_e2e.py.
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': status < 400 ? 'application/json' : 'application/problem+json' } });
const sent: [string, unknown][] = [];
const serve = (answer: (path: string, body: Record<string, unknown>) => Response) =>
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
            const path = String(url).replace(/^.*\/api\/v1/, '');
            const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
            sent.push([path, body]);
            return answer(path, body);
        }),
    );

afterEach(() => {
    sent.length = 0;
    clearSession();
    vi.unstubAllGlobals();
});

describe('FEAT-18 two-step sign-in', () => {
    it('walks through setup and shows the recovery codes once', async () => {
        let enabled = false;
        serve((path) => {
            if (path === '/me/account/2fa') return json({ enabled, required: false, recoveryCodesLeft: enabled ? 10 : 0 });
            if (path.endsWith('/setup')) return json({ secret: 'ABCDEFGH', uri: 'otpauth://totp/JobHot:a?secret=ABCDEFGH' });
            enabled = true;
            return json({ recoveryCodes: ['aaaaa-bbbbb', 'ccccc-ddddd'] });
        });
        const user = userEvent.setup();
        render(<TwoFactorSection />, { wrapper: MemoryRouter });
        await user.type(await screen.findByLabelText(/Mật khẩu hiện tại/), 'Secret#123');
        await user.click(screen.getByRole('button', { name: 'Bật xác thực 2 bước' }));
        expect(await screen.findByText('ABCDEFGH')).toBeInTheDocument();
        await user.type(screen.getByLabelText(/Mã từ ứng dụng/), '123456');
        await user.click(screen.getByRole('button', { name: 'Xác nhận và bật' }));
        expect(await screen.findByText('aaaaa-bbbbb')).toBeInTheDocument();
        expect(sent).toContainEqual(['/me/account/2fa/enable', { code: '123456' }]);
    });

    it('asks for the code at sign-in and sends it with the password', async () => {
        serve((_path, body) =>
            body['code']
                ? json({ accessToken: null, tokenType: 'Cookie', expiresIn: 1, user: { id: 1, email: 'a@jobhot.test', role: 'user', name: 'A', industry: null, company: null, avatar: null } })
                : json({ status: 401, code: 'auth.two_factor_required', detail: 'x' }, 401),
        );
        const user = userEvent.setup();
        render(<Login />, { wrapper: MemoryRouter });
        await user.type(screen.getByLabelText(/Email/), 'a@jobhot.test');
        await user.type(screen.getByLabelText(/^Mật khẩu/), 'Secret#123');
        await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));
        await user.type(await screen.findByLabelText(/Mã xác thực 2 bước/), '654321');
        await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));
        await vi.waitFor(() => expect(sent.at(-1)?.[1]).toMatchObject({ password: 'Secret#123', code: '654321' })); // pragma: allowlist secret
    });

    it('picks up the session a Google sign-in left in the cookie', async () => {
        serve(() => json({ id: 2, email: 'g@jobhot.test', role: 'user', name: 'G', industry: null, company: null, avatar: null }));
        render(
            <MemoryRouter initialEntries={['/login?external=ok']}>
                <ExternalSignInResult />
            </MemoryRouter>,
        );
        await vi.waitFor(() => expect(getSession()).toMatchObject({ isLoggedIn: true, email: 'g@jobhot.test' }));
        expect(sent[0]?.[0]).toBe('/me');
    });

    it('asks for the second step after Google, and explains a refusal', async () => {
        serve(() => json({ accessToken: null, tokenType: 'Cookie', expiresIn: 1, user: { id: 2, email: 'g@jobhot.test', role: 'user', name: 'G', industry: null, company: null, avatar: null } }));
        const user = userEvent.setup();
        const { unmount } = render(
            <MemoryRouter initialEntries={['/login?external=2fa']}>
                <ExternalSignInResult />
            </MemoryRouter>,
        );
        await user.type(screen.getByLabelText(/Mã xác thực 2 bước/), '123456');
        await user.click(screen.getByRole('button', { name: 'Xác nhận' }));
        await vi.waitFor(() => expect(sent).toContainEqual(['/auth/external-2fa', { code: '123456' }]));
        unmount();

        render(
            <MemoryRouter initialEntries={['/login?external_error=external.use_password']}>
                <ExternalSignInResult />
            </MemoryRouter>,
        );
        expect(screen.getByText(/đăng nhập bằng email và mật khẩu/)).toBeInTheDocument();
    });
});
