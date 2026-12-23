import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Register from './Register';
import { mockFetch } from '../test/fetchMock';
import { renderApp } from '../test/render';

const fillStepOne = async (email = 'an@example.com', password = 'mat-khau-1', confirm = 'mat-khau-1') => {
    await userEvent.type(screen.getByLabelText(/^Họ và tên/), 'Nguyễn Văn An');
    await userEvent.type(screen.getByLabelText(/^Email/), email);
    await userEvent.type(screen.getByLabelText(/^Mật khẩu \*/), password);
    await userEvent.type(screen.getByLabelText(/^Xác nhận mật khẩu/), confirm);
};

describe('Register (UI-10)', () => {
    it('tells a password manager which field is the account and which are new passwords', () => {
        renderApp(<Register />);
        expect(screen.getByLabelText(/^Email/)).toHaveAttribute('autocomplete', 'username');
        expect(screen.getByLabelText(/^Mật khẩu \*/)).toHaveAttribute('autocomplete', 'new-password');
        expect(screen.getByLabelText(/^Xác nhận mật khẩu/)).toHaveAttribute('autocomplete', 'new-password');
        expect(screen.getByLabelText(/^Họ và tên/)).toHaveAttribute('autocomplete', 'name');
    });

    it('marks a short password and a mismatching confirmation as soon as the field is left', async () => {
        renderApp(<Register />);
        await userEvent.type(screen.getByLabelText(/^Mật khẩu \*/), 'ngan');
        await userEvent.tab();
        expect(await screen.findByText('Mật khẩu tối thiểu 8 ký tự.')).toBeInTheDocument();

        await userEvent.type(screen.getByLabelText(/^Xác nhận mật khẩu/), 'khac');
        await userEvent.tab();
        expect(await screen.findByText('Mật khẩu không khớp.')).toBeInTheDocument();
    });

    it('does not go to step two with a problem, and goes with none', async () => {
        renderApp(<Register />);
        await fillStepOne('an@', 'mat-khau-1', 'mat-khau-1');
        await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
        expect(await screen.findByText('Email không hợp lệ.')).toBeInTheDocument();
        expect(screen.queryByText('Bạn là ai?')).not.toBeInTheDocument();

        await userEvent.clear(screen.getByLabelText(/^Email/));
        await userEvent.type(screen.getByLabelText(/^Email/), 'an@example.com');
        await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
        expect(await screen.findByText('Bạn là ai?')).toBeInTheDocument();
    });

    it('ends in a success state that moves focus to the heading and offers the next step', async () => {
        const calls = mockFetch({ 'POST /api/v1/auth/register': { status: 201 } });
        renderApp(<Register />);
        await fillStepOne();
        await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
        await userEvent.click(await screen.findByLabelText(/Người tìm việc/));
        await userEvent.click(screen.getByRole('checkbox'));
        await userEvent.click(screen.getByRole('button', { name: 'Hoàn tất đăng ký' }));

        const heading = await screen.findByRole('heading', { name: 'Đăng ký thành công' });
        expect(heading).toHaveFocus();
        expect(heading.closest('[role="status"]')).not.toBeNull(); // announced as a status, not an alert
        expect(screen.getByRole('button', { name: 'Đăng nhập ngay' })).toBeInTheDocument();
        expect(calls[0]?.body).toMatchObject({ email: 'an@example.com', role: 'job_seeker', acceptTerms: true });
    });

    it('keeps the form and shows the server message when registration fails', async () => {
        mockFetch({ 'POST /api/v1/auth/register': { status: 409, body: { detail: 'Email này đã được đăng ký.' } } });
        renderApp(<Register />);
        await fillStepOne();
        await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
        await userEvent.click(await screen.findByLabelText(/Người tìm việc/));
        await userEvent.click(screen.getByRole('checkbox'));
        await userEvent.click(screen.getByRole('button', { name: 'Hoàn tất đăng ký' }));

        expect(await screen.findByText('Email này đã được đăng ký.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hoàn tất đăng ký' })).toBeInTheDocument();
    });
});
