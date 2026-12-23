import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Ember from './Ember';
import System from './System';

describe('DES-07 design gallery', () => {
    beforeEach(() => {
        vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
        vi.stubGlobal('scrollTo', vi.fn());
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        localStorage.removeItem('ember-theme');
        delete document.documentElement.dataset.theme;
    });
    it('restores application results after an empty search', async () => {
        render(<Ember />);
        await userEvent.type(screen.getByRole('searchbox'), 'xyz');
        expect(screen.getByText('Không có kết quả')).toBeVisible();
        await userEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
        expect(screen.getByRole('button', { name: /Senior Product Designer Figma/ })).toBeVisible();
    });
    it('keeps the chosen theme through a retry', async () => {
        render(<Ember />);
        await userEvent.click(screen.getByRole('button', { name: 'Chế độ tối' }));
        await userEvent.click(screen.getByRole('button', { name: 'DES-07' }));
        await userEvent.click(screen.getByRole('button', { name: 'Lỗi tải' }));
        await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
        expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
        expect(screen.getByRole('searchbox')).toBeVisible();
    });
    it('keeps the OTP form open on error and accepts only the displayed example', async () => {
        render(<System page="forgot" go={vi.fn()} notify={vi.fn()} />);
        await userEvent.type(screen.getByLabelText('Email'), 'reader@example.com');
        await userEvent.click(screen.getByText('Tiếp tục'));
        const code = screen.getByLabelText('Mã OTP');
        expect(screen.getByText('Tiếp tục')).toBeDisabled();
        await userEvent.type(code, '999999');
        await userEvent.click(screen.getByText('Tiếp tục'));
        expect(screen.getByRole('alert')).toBeVisible();
        await userEvent.clear(code);
        await userEvent.type(code, '123456');
        await userEvent.click(screen.getByText('Tiếp tục'));
        expect(screen.getByText('Đặt lại mật khẩu')).toBeVisible();
    });
});
