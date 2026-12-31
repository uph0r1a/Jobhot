import { describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ForgotPassword from './ForgotPassword';
import { mockFetch } from '../test/fetchMock';
import { renderApp } from '../test/render';

const OTP_ROUTE = 'POST /api/v1/auth/password-reset/verify';

describe('ForgotPassword — the three password-reset actions', () => {
    it('walks e-mail → code → new password and sends exactly what the API expects', async () => {
        const calls = mockFetch({
            'POST /api/v1/auth/password-reset': { status: 202 },
            [OTP_ROUTE]: { body: { verificationToken: 'tok-123' } },
            'POST /api/v1/auth/password-reset/confirm': { status: 202 },
        });
        renderApp(<ForgotPassword />);

        await userEvent.type(screen.getByLabelText(/Địa chỉ email/), 'an@example.com');
        await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));

        for (const [index, digit] of ['1', '2', '3', '4', '5', '6'].entries()) {
            await userEvent.type(await screen.findByLabelText(`Chữ số ${index + 1}`), digit);
        }
        await userEvent.click(screen.getByRole('button', { name: 'Xác minh mã OTP' }));

        await userEvent.type(await screen.findByLabelText(/^Mật khẩu mới/), 'mat-khau-moi-1');
        await userEvent.type(screen.getByLabelText(/Xác nhận mật khẩu mới/), 'mat-khau-moi-1');
        await userEvent.click(screen.getByRole('button', { name: 'Đặt mật khẩu mới' }));

        expect(await screen.findByText('Đặt lại thành công')).toBeInTheDocument();
        expect(calls.map((call) => call.body)).toEqual([
            { email: 'an@example.com' },
            { email: 'an@example.com', otp: '123456' },
            { email: 'an@example.com', password: 'mat-khau-moi-1', verificationToken: 'tok-123' },
        ]);
    });

    it('shows the server message for a wrong code and stays on the code step', async () => {
        mockFetch({
            'POST /api/v1/auth/password-reset': { status: 202 },
            [OTP_ROUTE]: { status: 400, body: { detail: 'Mã OTP không đúng hoặc đã hết hạn.' } },
        });
        renderApp(<ForgotPassword />);

        await userEvent.type(screen.getByLabelText(/Địa chỉ email/), 'an@example.com');
        await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));
        for (const [index, digit] of ['9', '9', '9', '9', '9', '9'].entries()) {
            await userEvent.type(await screen.findByLabelText(`Chữ số ${index + 1}`), digit);
        }
        await userEvent.click(screen.getByRole('button', { name: 'Xác minh mã OTP' }));

        expect(await screen.findByText('Mã OTP không đúng hoặc đã hết hạn.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Xác minh mã OTP' })).toBeInTheDocument();
    });

    it('does not call the API for a mismatching confirmation', async () => {
        const calls = mockFetch({
            'POST /api/v1/auth/password-reset': { status: 202 },
            [OTP_ROUTE]: { body: { verificationToken: 't' } },
        });
        renderApp(<ForgotPassword />);

        await userEvent.type(screen.getByLabelText(/Địa chỉ email/), 'an@example.com');
        await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));
        for (const [index, digit] of ['1', '2', '3', '4', '5', '6'].entries()) {
            await userEvent.type(await screen.findByLabelText(`Chữ số ${index + 1}`), digit);
        }
        await userEvent.click(screen.getByRole('button', { name: 'Xác minh mã OTP' }));
        await userEvent.type(await screen.findByLabelText(/^Mật khẩu mới/), 'mat-khau-moi-1');
        await userEvent.type(screen.getByLabelText(/Xác nhận mật khẩu mới/), 'khac-hoan-toan');
        await userEvent.click(screen.getByRole('button', { name: 'Đặt mật khẩu mới' }));

        expect(await screen.findByText('Mật khẩu không khớp.')).toBeInTheDocument();
        await waitFor(() => expect(calls.filter((call) => call.path.endsWith('/password-reset/confirm'))).toHaveLength(0));
    });

    it('accepts the whole code in one paste and shows the new-password step with a hidden account name for the password manager', async () => {
        mockFetch({
            'POST /api/v1/auth/password-reset': { status: 202 },
            [OTP_ROUTE]: { body: { verificationToken: 'tok-9' } },
        });
        renderApp(<ForgotPassword />);
        await userEvent.type(screen.getByLabelText(/Địa chỉ email/), 'an@example.com');
        await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));

        await userEvent.click(await screen.findByLabelText('Chữ số 1'));
        await userEvent.paste('654 321');
        expect(screen.getByLabelText('Chữ số 6')).toHaveValue('1');
        await userEvent.click(screen.getByRole('button', { name: 'Xác minh mã OTP' }));

        expect(await screen.findByLabelText(/^Mật khẩu mới/)).toHaveAttribute('autocomplete', 'new-password');
        expect(document.querySelector('input[name="username"]')).toHaveValue('an@example.com');
    });

    it('ends in a failure state with a way forward when the verified code has expired', async () => {
        mockFetch({
            'POST /api/v1/auth/password-reset': { status: 202 },
            [OTP_ROUTE]: { body: { verificationToken: 'old' } },
            'POST /api/v1/auth/password-reset/confirm': { status: 401, body: { detail: 'Mã xác minh không hợp lệ hoặc đã hết hạn.', code: 'auth.reset_token_invalid' } },
        });
        renderApp(<ForgotPassword />);
        await userEvent.type(screen.getByLabelText(/Địa chỉ email/), 'an@example.com');
        await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));
        await userEvent.click(await screen.findByLabelText('Chữ số 1'));
        await userEvent.paste('123456');
        await userEvent.click(screen.getByRole('button', { name: 'Xác minh mã OTP' }));
        await userEvent.type(await screen.findByLabelText(/^Mật khẩu mới/), 'mat-khau-moi-1');
        await userEvent.type(screen.getByLabelText(/Xác nhận mật khẩu mới/), 'mat-khau-moi-1');
        await userEvent.click(screen.getByRole('button', { name: 'Đặt mật khẩu mới' }));

        const heading = await screen.findByRole('heading', { name: 'Phiên đặt lại đã hết hạn' });
        expect(heading).toHaveFocus();
        expect(screen.getByRole('alert')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Nhận mã mới' }));
        expect(await screen.findByLabelText(/Địa chỉ email/)).toBeInTheDocument();
    });
});

describe('ForgotPassword form behaviour (TS-13)', () => {
    it('does not call the API for a bad address, and clears the error on typing', async () => {
        const calls = mockFetch({});
        renderApp(<ForgotPassword />);
        expect(screen.getByLabelText(/Địa chỉ email/)).toHaveAttribute('name', 'username');
        await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));
        expect(await screen.findByText('Vui lòng nhập email.')).toBeInTheDocument();
        await userEvent.type(screen.getByLabelText(/Địa chỉ email/), 'an@');
        expect(screen.queryByText('Vui lòng nhập email.')).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));
        expect(await screen.findByText('Email không hợp lệ.')).toBeInTheDocument();
        expect(calls).toHaveLength(0);
    });

    it('shows the server message on the e-mail step', async () => {
        mockFetch({ 'POST /api/v1/auth/password-reset': { status: 429, body: { detail: 'Thử lại sau.' } } });
        renderApp(<ForgotPassword />);
        await userEvent.type(screen.getByLabelText(/Địa chỉ email/), 'an@example.com');
        await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));
        expect(await screen.findByText('Thử lại sau.')).toBeInTheDocument();
    });

    it('asks for all six digits before calling the API', async () => {
        const calls = mockFetch({ 'POST /api/v1/auth/password-reset': { status: 202 } });
        renderApp(<ForgotPassword />);
        await userEvent.type(screen.getByLabelText(/Địa chỉ email/), 'an@example.com');
        await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));
        await userEvent.click(await screen.findByLabelText('Chữ số 1'));
        await userEvent.paste('123');
        await userEvent.click(screen.getByRole('button', { name: 'Xác minh mã OTP' }));
        expect(await screen.findByText('Vui lòng nhập đủ mã OTP (6 chữ số).')).toBeInTheDocument();
        expect(calls).toHaveLength(1);
    });

    it('empties the boxes and restarts the countdown when the code is sent again', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
            const calls = mockFetch({
                'POST /api/v1/auth/password-reset': { status: 202 },
                [OTP_ROUTE]: { status: 400, body: { detail: 'Mã OTP không đúng.' } },
            });
            renderApp(<ForgotPassword />);
            await userEvent.type(screen.getByLabelText(/Địa chỉ email/), 'an@example.com');
            await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));
            await userEvent.click(await screen.findByLabelText('Chữ số 1'));
            await userEvent.paste('111111');
            await userEvent.click(screen.getByRole('button', { name: 'Xác minh mã OTP' }));
            expect(await screen.findByText('Mã OTP không đúng.')).toBeInTheDocument();

            // one tick per act(): the next second is only scheduled after the last one has rendered
            for (let second = 0; second < 60; second += 1) {
                await act(() => vi.advanceTimersByTimeAsync(1000));
            }
            await userEvent.click(screen.getByRole('button', { name: 'Gửi lại mã OTP' }));

            await waitFor(() => expect(screen.getByLabelText('Chữ số 1')).toHaveValue(''));
            expect(screen.getByLabelText('Chữ số 6')).toHaveValue('');
            expect(screen.queryByText('Mã OTP không đúng.')).not.toBeInTheDocument();
            expect(screen.getByText(/Gửi lại mã sau/)).toBeInTheDocument();
            expect(calls.filter((call) => call.path === '/api/v1/auth/password-reset')).toHaveLength(2);
        } finally {
            vi.useRealTimers();
        }
    });
});
