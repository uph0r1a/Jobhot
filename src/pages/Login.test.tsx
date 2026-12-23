import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Login from './Login';
import { mockFetch } from '../test/fetchMock';
import { renderApp } from '../test/render';

describe('Login (UI-10)', () => {
    it('is password-manager friendly: username and current-password, no paste blocking, e-mail keyboard', () => {
        renderApp(<Login />);
        const email = screen.getByLabelText(/^Email/);
        const password = screen.getByLabelText(/^Mật khẩu/);
        expect(email).toHaveAttribute('autocomplete', 'username');
        expect(email).toHaveAttribute('type', 'email');
        expect(email).toHaveAttribute('autocapitalize', 'none');
        expect(password).toHaveAttribute('autocomplete', 'current-password');
        expect(password).toHaveAttribute('type', 'password');
        expect(password).not.toHaveAttribute('onpaste');
    });

    it('judges a field when it is left, not while typing, and not when it was never touched', async () => {
        renderApp(<Login />);
        const email = screen.getByLabelText(/^Email/);

        await userEvent.type(email, 'an@');
        expect(screen.queryByText('Email không hợp lệ.')).not.toBeInTheDocument();

        await userEvent.tab();
        expect(await screen.findByText('Email không hợp lệ.')).toBeInTheDocument();
        expect(email).toHaveAttribute('aria-invalid', 'true');

        await userEvent.type(email, 'x.vn'); // typing again clears it
        expect(screen.queryByText('Email không hợp lệ.')).not.toBeInTheDocument();

        await userEvent.click(screen.getByLabelText(/^Mật khẩu/));
        await userEvent.tab(); // an empty, untouched password is not nagged about
        expect(screen.queryByText('Vui lòng nhập mật khẩu.')).not.toBeInTheDocument();
    });

    it('reports every problem on submit and sends nothing', async () => {
        const calls = mockFetch({});
        renderApp(<Login />);
        await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
        expect(await screen.findByText('Vui lòng nhập email.')).toBeInTheDocument();
        expect(screen.getByText('Vui lòng nhập mật khẩu.')).toBeInTheDocument();
        expect(calls).toHaveLength(0);
    });

    it('shows the server message and keeps what was typed when the sign-in fails', async () => {
        mockFetch({ 'POST /api/v1/auth/login': { status: 401, body: { detail: 'Email hoặc mật khẩu không đúng.' } } });
        renderApp(<Login />);
        await userEvent.type(screen.getByLabelText(/^Email/), 'an@example.com');
        await userEvent.type(screen.getByLabelText(/^Mật khẩu/), 'sai-mat-khau');
        await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

        expect(await screen.findByText('Email hoặc mật khẩu không đúng.')).toBeInTheDocument();
        await waitFor(() => expect(screen.getByLabelText(/^Email/)).toHaveValue('an@example.com'));
    });

    it('offers no social buttons while none is configured', () => {
        renderApp(<Login />);
        expect(screen.queryByRole('link', { name: /Tiếp tục với/ })).not.toBeInTheDocument();
    });
});
