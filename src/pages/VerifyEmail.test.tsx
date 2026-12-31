import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import EmailVerificationNotice from '../components/account/EmailVerificationNotice';
import { mockFetch } from '../test/fetchMock';
import VerifyEmail from './VerifyEmail';

afterEach(() => {
    vi.unstubAllGlobals();
    window.location.hash = '';
});

describe('e-mail verification (FEAT-05)', () => {
    it('confirms only after a click, sending the token from the fragment', async () => {
        window.location.hash = '#5.1900000000.abc';
        const calls = mockFetch({ 'POST /api/v1/auth/verify-email': { status: 204 } });
        render(
            <MemoryRouter>
                <VerifyEmail />
            </MemoryRouter>,
        );
        expect(calls).toHaveLength(0);
        await userEvent.click(screen.getByRole('button', { name: 'Xác nhận email của tôi' }));
        expect(await screen.findByRole('status')).toHaveTextContent('đã được xác nhận');
        expect(calls[0]?.body).toEqual({ token: '5.1900000000.abc' });
    });

    it('offers resend only while confirmation is needed', async () => {
        const calls = mockFetch({ 'GET /api/v1/email-verification': { body: { required: true } }, 'POST /api/v1/email-verification/resend': { status: 204 } });
        render(<EmailVerificationNotice />);
        await userEvent.click(await screen.findByRole('button', { name: 'Gửi lại email xác nhận' }));
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Đã gửi lại'));
        expect(calls.some((call) => call.method === 'POST')).toBe(true);
    });
});
