import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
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
    afterEach(() => {
        vi.restoreAllMocks();
    });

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

    it('says so when the account was created without the picture (NEW-115)', async () => {
        mockFetch({ 'POST /api/v1/auth/register': { status: 201, body: { role: 'user', warning: 'avatar_not_saved' } } });
        renderApp(<Register />);
        await fillStepOne();
        await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
        await userEvent.click(await screen.findByLabelText(/Người tìm việc/));
        await userEvent.click(screen.getByRole('checkbox'));
        await userEvent.click(screen.getByRole('button', { name: 'Hoàn tất đăng ký' }));

        expect(await screen.findByText(/ảnh đại diện không dùng được/)).toBeInTheDocument();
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

const toStepTwo = async () => {
    await fillStepOne();
    await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
    await screen.findByText('Bạn là ai?');
};

describe('Register form behaviour (TS-13)', () => {
    it('keeps the input names a password manager reads', () => {
        renderApp(<Register />);
        expect(screen.getByLabelText(/^Họ và tên/)).toHaveAttribute('name', 'name');
        expect(screen.getByLabelText(/^Email/)).toHaveAttribute('name', 'username');
        expect(screen.getByLabelText(/^Mật khẩu \*/)).toHaveAttribute('name', 'new-password');
        expect(screen.getByLabelText(/^Xác nhận mật khẩu/)).toHaveAttribute('name', 'confirm-password');
    });

    it('clears a field error on typing and does not judge again until the field is left', async () => {
        renderApp(<Register />);
        await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
        expect(await screen.findByText('Vui lòng nhập email.')).toBeInTheDocument();
        await userEvent.type(screen.getByLabelText(/^Email/), 'a');
        expect(screen.queryByText('Vui lòng nhập email.')).not.toBeInTheDocument();
        expect(screen.queryByText('Email không hợp lệ.')).not.toBeInTheDocument();
        await userEvent.tab();
        expect(await screen.findByText('Email không hợp lệ.')).toBeInTheDocument();
    });

    it('does not judge an empty field that is only passed through', async () => {
        renderApp(<Register />);
        await userEvent.click(screen.getByLabelText(/^Email/));
        await userEvent.tab();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('judges the confirmation again when the password changes', async () => {
        renderApp(<Register />);
        await userEvent.type(screen.getByLabelText(/^Mật khẩu \*/), 'mat-khau-1');
        await userEvent.type(screen.getByLabelText(/^Xác nhận mật khẩu/), 'mat-khau-1');
        await userEvent.type(screen.getByLabelText(/^Mật khẩu \*/), '2');
        await userEvent.tab();
        expect(await screen.findByText('Mật khẩu không khớp.')).toBeInTheDocument();
    });

    it('moves focus to the first field with a problem on submit', async () => {
        renderApp(<Register />);
        await userEvent.type(screen.getByLabelText(/^Họ và tên/), 'An');
        await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
        await waitFor(() => expect(screen.getByLabelText(/^Email/)).toHaveFocus());
    });

    it('keeps what was typed when going back from step two', async () => {
        renderApp(<Register />);
        await toStepTwo();
        await userEvent.click(screen.getByRole('button', { name: 'Quay lại' }));
        expect(screen.getByLabelText(/^Họ và tên/)).toHaveValue('Nguyễn Văn An');
        expect(screen.getByLabelText(/^Email/)).toHaveValue('an@example.com');
        expect(screen.getByLabelText(/^Mật khẩu \*/)).toHaveValue('mat-khau-1');
        expect(screen.getByLabelText(/^Xác nhận mật khẩu/)).toHaveValue('mat-khau-1');
    });

    it('asks for an account type first, then for consent, and calls nothing meanwhile', async () => {
        const calls = mockFetch({});
        renderApp(<Register />);
        await toStepTwo();
        const submit = screen.getByRole('button', { name: 'Hoàn tất đăng ký' });
        await userEvent.click(submit);
        expect(await screen.findByText('Vui lòng chọn loại tài khoản.')).toBeInTheDocument();
        expect(screen.queryByText('Vui lòng đồng ý để tạo tài khoản.')).not.toBeInTheDocument();
        await userEvent.click(screen.getByLabelText(/Nhà tuyển dụng/));
        expect(screen.queryByText('Vui lòng chọn loại tài khoản.')).not.toBeInTheDocument();
        await userEvent.click(submit);
        expect(await screen.findByText('Vui lòng đồng ý để tạo tài khoản.')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('checkbox'));
        expect(screen.queryByText('Vui lòng đồng ý để tạo tài khoản.')).not.toBeInTheDocument();
        expect(calls).toHaveLength(0);
    });

    it('sends the whole body, trimmed, and keeps the industry across a change of account type', async () => {
        const calls = mockFetch({ 'POST /api/v1/auth/register': { status: 201 } });
        renderApp(<Register />);
        await userEvent.type(screen.getByLabelText(/^Họ và tên/), '  Nguyễn Văn An  ');
        await userEvent.type(screen.getByLabelText(/^Email/), 'an@example.com');
        await userEvent.type(screen.getByLabelText(/^Mật khẩu \*/), 'mat-khau-1');
        await userEvent.type(screen.getByLabelText(/^Xác nhận mật khẩu/), 'mat-khau-1');
        await userEvent.click(screen.getByRole('button', { name: /Tiếp theo/ }));
        await userEvent.click(await screen.findByLabelText(/Người tìm việc/));
        await userEvent.selectOptions(screen.getByLabelText(/^Ngành nghề quan tâm/), 'Thiết kế');
        await userEvent.click(screen.getByLabelText(/Nhà tuyển dụng/));
        await userEvent.type(screen.getByLabelText(/^Tên công ty/), ' FPT ');
        await userEvent.click(screen.getByLabelText(/Người tìm việc/));
        expect(screen.getByLabelText(/^Ngành nghề quan tâm/)).toHaveValue('Thiết kế');
        await userEvent.click(screen.getByLabelText(/Nhà tuyển dụng/));
        expect(screen.getByLabelText(/^Tên công ty/)).toHaveValue(' FPT ');
        await userEvent.click(screen.getByRole('checkbox'));
        await userEvent.click(screen.getByRole('button', { name: 'Hoàn tất đăng ký' }));
        await screen.findByRole('heading', { name: 'Đăng ký thành công' });
        expect(calls[0]?.body).toEqual({
            fullName: 'Nguyễn Văn An',
            email: 'an@example.com',
            password: 'mat-khau-1',
            role: 'employer',
            industry: 'Thiết kế',
            company: 'FPT',
            acceptTerms: true,
        });
    });

    it('sends multipart with the resized picture when one was chosen (API-06)', async () => {
        // jsdom draws nothing, so stand in for the decode and canvas steps of the resize.
        vi.stubGlobal(
            'Image',
            class {
                width = 512;
                height = 256;
                onload: (() => void) | null = null;
                set src(_: string) {
                    queueMicrotask(() => this.onload?.());
                }
            },
        );
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => undefined } as unknown as CanvasRenderingContext2D);
        vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,/9j/');
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['jpeg'], { type: 'image/jpeg' })));
        const calls = mockFetch({ 'POST /api/v1/auth/register': { status: 201 } });
        renderApp(<Register />);
        await userEvent.upload(screen.getByLabelText('Chọn ảnh đại diện'), new File(['x'], 'me.png', { type: 'image/png' }));
        await screen.findByRole('img', { name: 'Ảnh đại diện đã chọn' });
        await toStepTwo();
        await userEvent.click(screen.getByLabelText(/Người tìm việc/));
        await userEvent.click(screen.getByRole('checkbox'));
        await userEvent.click(screen.getByRole('button', { name: 'Hoàn tất đăng ký' }));
        await screen.findByRole('heading', { name: 'Đăng ký thành công' });

        const body = calls[0]?.body as FormData;
        expect(body).toBeInstanceOf(FormData);
        expect(body.get('email')).toBe('an@example.com');
        expect(body.get('acceptTerms')).toBe('true');
        expect((body.get('avatar') as File).name).toBe('avatar.jpg');
        expect(calls[0]?.headers.get('Content-Type')).toBeNull();
    });
});
