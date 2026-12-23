import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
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
