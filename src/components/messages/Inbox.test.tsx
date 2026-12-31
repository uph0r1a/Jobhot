import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Inbox from './Inbox';
import * as schemas from '../../lib/apiSchemas';

afterEach(() => vi.unstubAllGlobals());
it('FEAT-21: trims messages, preserves failed drafts and sends only to the selected application', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const threads = [1, 2].map((id) => ({ id, jobId: id, title: 'Design', company: 'JobHot', name: `Contact ${id}`, preview: 'Hello', lastAt: new Date().toISOString(), unread: 0 }));
    const request = vi.fn().mockImplementation(async (path: string) => (path.startsWith('?') ? { items: threads, total: threads.length } : path ? [] : threads));
    render(<Inbox request={request} />);
    fireEvent.click(await screen.findByRole('button', { name: /Contact 2/ }));
    const text = await screen.findByRole('textbox', { name: 'Tin nhắn' });
    const send = screen.getByRole('button', { name: 'Gửi' });
    fireEvent.change(text, { target: { value: '   ' } });
    expect(send).toBeDisabled();
    fireEvent.change(text, { target: { value: '  Chào bạn!  ' } });
    await waitFor(() => expect(request).toHaveBeenCalledWith('/2', undefined, schemas.chatMessages));
    request.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(send);
    await screen.findByRole('alert');
    expect(text).toHaveValue('  Chào bạn!  ');
    fireEvent.click(send);
    await waitFor(() => expect(text).toHaveValue(''));
    expect(request).toHaveBeenCalledWith('/2', { body: 'Chào bạn!' });
    expect(request).not.toHaveBeenCalledWith('/1', expect.anything());
});

const thread = (id: number) => ({ id, jobId: id, title: 'Design', company: 'JobHot', name: `Contact ${id}`, preview: 'Hello', lastAt: new Date().toISOString(), unread: 0 });

it('API-01: the inbox is paged; a button loads the next page and the list grows', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const request = vi.fn().mockImplementation(async (path: string) => {
        if (path === '?page=1&pageSize=50') return { items: [thread(1), thread(2)], total: 3 };
        if (path === '?page=2&pageSize=50') return { items: [thread(3)], total: 3 };
        return [];
    });
    render(<Inbox request={request} />);

    await screen.findByRole('button', { name: /Contact 2/ });
    expect(screen.queryByRole('button', { name: /Contact 3/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Tải thêm cuộc trò chuyện/ }));

    expect(await screen.findByRole('button', { name: /Contact 3/ })).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith('?page=2&pageSize=50', undefined, schemas.paged(schemas.thread));
    expect(screen.queryByRole('button', { name: /Tải thêm cuộc trò chuyện/ })).toBeNull();
});

it('API-01: a link to a conversation that is not on the first page still finds it', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const request = vi.fn().mockImplementation(async (path: string) => {
        if (path === '?page=1&pageSize=50') return { items: [thread(1), thread(2)], total: 3 };
        if (path === '?page=2&pageSize=50') return { items: [thread(3)], total: 3 };
        return [];
    });
    render(<Inbox request={request} initial={3} />);

    await waitFor(() => expect(request).toHaveBeenCalledWith('?page=2&pageSize=50', undefined, schemas.paged(schemas.thread)));
    expect(await screen.findByRole('button', { name: /Contact 3/ })).toBeInTheDocument();
});

it('NEW-236: the history of a deleted posting is shown without a composer or a job link', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const request = vi
        .fn()
        .mockImplementation(async (path: string) =>
            path.startsWith('?') ? { items: [{ ...thread(1), readOnly: true }], total: 1 } : [{ id: 5, body: 'Lịch cũ', sentAt: '2026-12-01T02:00:00Z', mine: false, seen: true }],
        );
    render(<Inbox request={request} initial={1} />);

    expect(await screen.findByText('Lịch cũ')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Tin tuyển dụng đã bị gỡ nên không thể gửi thêm tin nhắn.');
    expect(screen.queryByRole('textbox', { name: 'Tin nhắn' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xem tin' })).toBeNull();
});
