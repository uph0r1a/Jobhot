import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '../ui/Toast';
import RatingsTab from './RatingsTab';
import { mockFetch } from '../../test/fetchMock';

const row = (id: number, rating: number, comment: string | null) => ({ id, rating, comment, createdAt: null, published: false });

describe('publishing a testimonial (FEAT-22)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('offers it only for comments of four stars or more, and sends the choice', async () => {
        const calls = mockFetch({
            'GET /api/v1/admin/ratings': { body: { items: [row(1, 5, 'Rất tốt'), row(2, 2, 'Tệ'), row(3, 5, null)], page: 1, pageSize: 20, total: 3 } },
            'GET /api/v1/admin/ratings/summary': { body: { count: 3, average: 4, distribution: [0, 1, 0, 0, 2] } },
            'PUT /api/v1/admin/ratings/1/publication': { status: 204 },
        });
        render(
            <ToastProvider>
                <RatingsTab />
            </ToastProvider>,
        );
        const buttons = await screen.findAllByRole('button', { name: 'Đưa lên trang chủ' });
        expect(buttons).toHaveLength(1);
        await userEvent.click(buttons[0] as HTMLElement);
        await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/v1/admin/ratings/1/publication')).toBe(true));
    });
});
