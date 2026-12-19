import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MessagesTab from './MessagesTab';
import { mockFetch, problem } from '../../test/fetchMock';
import { renderApp } from '../../test/render';
import type { ContactMessage } from '../../types/rest';

const message: ContactMessage = { id: 1, name: 'Lê Văn Cường', email: 'cuong@example.com', message: 'Dòng một\nDòng hai <b>không phải HTML</b>', createdAt: '2026-12-02T09:30:00' };
const list = (items: ContactMessage[]) => ({ body: { items, page: 1, pageSize: 15, total: items.length } });

describe('admin MessagesTab', () => {
    it('lists messages as plain text with a reply link', async () => {
        mockFetch({ 'GET /api/v1/admin/messages': list([message]) });
        renderApp(<MessagesTab />);

        expect(await screen.findByText('Lê Văn Cường')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /cuong@example.com/ })).toHaveAttribute('href', 'mailto:cuong@example.com');
        // The markup typed by the sender is shown as text, never interpreted.
        expect(screen.getByText(/<b>không phải HTML<\/b>/)).toBeInTheDocument();
        expect(document.querySelector('b')).toBeNull();
    });

    it('sends the search term to the server', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/messages': list([message]) });
        renderApp(<MessagesTab />);
        await screen.findByText('Lê Văn Cường');

        await userEvent.type(screen.getByLabelText('Tìm trong tin nhắn'), 'cuong');

        await waitFor(() => expect(calls.some((call) => call.query.get('search') === 'cuong')).toBe(true));
    });

    it('shows an empty state and an error state with retry', async () => {
        let fail = true;
        mockFetch({ 'GET /api/v1/admin/messages': () => (fail ? problem(500, 'Máy chủ gặp lỗi.', 'x') : list([])) });
        renderApp(<MessagesTab />);

        expect(await screen.findByText('Máy chủ gặp lỗi.')).toBeInTheDocument();
        fail = false;
        await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

        expect(await screen.findByText('Chưa có tin nhắn')).toBeInTheDocument();
    });
});
