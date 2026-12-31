import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Notifications from './Notifications';
import NotificationBell from '../components/layout/NotificationBell';
import { describeNotification } from '../lib/notifications';

const row = { id: 7, kind: 'job.rejected', subject: 'Dev', detail: 'Thiếu lương', refId: 1, createdAt: '2026-12-27T01:00:00Z', read: false };

const stub = (items = [row]) => {
    let unread = items.filter((i) => !i.read).length;
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
            unread = 0;
            return new Response(null, { status: 204 });
        }
        return new Response(JSON.stringify({ items: items.map((i) => ({ ...i, read: unread === 0 })), page: 1, pageSize: 20, total: items.length, unread }));
    });
    vi.stubGlobal('fetch', fetch);
    return fetch;
};

afterEach(() => vi.unstubAllGlobals());

describe('notification centre (FEAT-16)', () => {
    it('words each kind and survives an unknown one', () => {
        expect(describeNotification({ kind: 'job.closed', subject: 'Dev', detail: 'ACME' })).toEqual({
            title: 'Tin “Dev” đã đóng',
            body: 'ACME không còn nhận hồ sơ cho tin này. Đơn của bạn vẫn được lưu.',
            to: '/applications',
        });
        expect(describeNotification({ kind: 'application.status', subject: 'Dev', detail: 'interview' }).body).toBe('Trạng thái: Phỏng vấn.');
        expect(describeNotification({ kind: 'application.new', subject: 'Dev' }).to).toBe('/employer');
        expect(describeNotification({ kind: 'something.later' }).to).toBe('/notifications');
    });

    it('marks everything read and updates the bell', async () => {
        const fetch = stub();
        render(
            <MemoryRouter>
                <NotificationBell />
                <Notifications />
            </MemoryRouter>,
        );

        expect(await screen.findByText('Lý do: Thiếu lương')).toBeInTheDocument();
        expect(await screen.findByRole('link', { name: 'Thông báo, 1 chưa đọc' })).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Đánh dấu tất cả đã đọc' }));

        await waitFor(() => expect(screen.getByRole('link', { name: 'Thông báo' })).toBeInTheDocument());
        expect(await screen.findByText('Bạn đã đọc hết')).toBeInTheDocument();
        expect(fetch.mock.calls.find(([, init]) => init?.method === 'POST')?.[1]?.body).toBe('{}');
    });

    it('says so when there is nothing', async () => {
        stub([]);
        render(
            <MemoryRouter>
                <Notifications />
            </MemoryRouter>,
        );
        expect(await screen.findByText('Chưa có thông báo')).toBeInTheDocument();
    });
});
