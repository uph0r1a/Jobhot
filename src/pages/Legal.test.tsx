import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Privacy from './Privacy';
import Terms from './Terms';
import Register from './Register';
import { NOT_SET } from '../lib/legal';
import { mockFetch } from '../test/fetchMock';
import { renderApp } from '../test/render';

describe('Privacy and Terms pages (SEC-20)', () => {
    it('show a visible marker, not a blank, when the operator details are not configured', () => {
        renderApp(<Privacy />);
        expect(screen.getByRole('heading', { level: 1, name: 'Chính sách quyền riêng tư' })).toBeInTheDocument();
        expect(screen.getAllByText(new RegExp(NOT_SET.replace(/[[\]]/g, '\\$&'))).length).toBeGreaterThan(0);
    });

    it('terms page renders every numbered section and links to the privacy policy', () => {
        renderApp(<Terms />);
        expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(9);
        expect(screen.getByRole('link', { name: 'Chính sách quyền riêng tư' })).toHaveAttribute('href', '/privacy');
    });
});

describe('Register consent (SEC-20)', () => {
    const toStepTwo = async () => {
        renderApp(<Register />);
        await userEvent.type(screen.getByLabelText(/Họ và tên/), 'An Nguyễn');
        await userEvent.type(screen.getByLabelText(/^Email/), 'an@example.com');
        await userEvent.type(screen.getByLabelText(/^Mật khẩu/), 'Matkhau#12');
        await userEvent.type(screen.getByLabelText(/Xác nhận mật khẩu/), 'Matkhau#12');
        await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
        await userEvent.click(await screen.findByRole('radio', { name: /Người tìm việc/ }));
    };

    it('is unticked by default, blocks sign-up until ticked, then sends acceptTerms: true', async () => {
        const calls = mockFetch({ 'POST /api/v1/auth/register': { status: 201, body: { role: 'user' } } });
        await toStepTwo();
        const box = screen.getByRole('checkbox', { name: /Điều khoản sử dụng/ });
        expect(box).not.toBeChecked();

        await userEvent.click(screen.getByRole('button', { name: 'Hoàn tất đăng ký' }));
        expect(await screen.findByText('Vui lòng đồng ý để tạo tài khoản.')).toBeInTheDocument();
        expect(calls).toHaveLength(0);

        await userEvent.click(box);
        await userEvent.click(screen.getByRole('button', { name: 'Hoàn tất đăng ký' }));
        expect(await screen.findByText(/Đăng ký thành công/)).toBeInTheDocument();
        expect(calls[0]?.body).toMatchObject({ acceptTerms: true, email: 'an@example.com' });
    });
});
