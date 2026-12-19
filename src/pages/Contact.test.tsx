import { fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderApp } from '../test/render';
import Contact from './Contact';

afterEach(() => {
    vi.unstubAllGlobals();
});

it.each([0, 429, 500])('NEW-27: keeps the draft on failure %i and confirms only a successful retry', async (status) => {
    const request = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    if (status) request.mockResolvedValueOnce(new Response(null, { status }));
    else request.mockRejectedValueOnce(new TypeError('offline'));
    vi.stubGlobal('fetch', request);
    renderApp(<Contact />);
    const message = screen.getByPlaceholderText('Nhập nội dung phản hồi của bạn');
    fireEvent.change(screen.getByPlaceholderText('Nguyễn Văn A'), { target: { value: 'Lan' } });
    fireEvent.change(screen.getByPlaceholderText('example@email.com'), { target: { value: 'lan@example.org' } });
    fireEvent.change(message, { target: { value: 'Xin chào' } });
    const submit = screen.getByRole('button', { name: 'Gửi phản hồi' });
    fireEvent.click(submit);
    expect(await screen.findByText(/Không thể kết nối|thao tác quá nhanh|Máy chủ gặp lỗi/)).toBeVisible();
    expect(screen.queryByText(/Đã gửi thành công/)).toBeNull();
    expect(message).toHaveValue('Xin chào');
    fireEvent.click(submit);
    expect(await screen.findByText(/Đã gửi thành công/)).toBeVisible();
    expect(request).toHaveBeenCalledTimes(2);
});

it('NEW-27: shows a rating error instead of a receipt', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 429 })));
    renderApp(<Contact />);
    fireEvent.click(screen.getByRole('radio', { name: /4 sao/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi đánh giá' }));
    expect(await screen.findByText(/thao tác quá nhanh/)).toBeVisible();
    expect(screen.queryByText(/Bạn đã chấm/)).toBeNull();
});
