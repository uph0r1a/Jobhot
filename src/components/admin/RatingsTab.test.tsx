import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RatingsTab from './RatingsTab';
import { mockFetch } from '../../test/fetchMock';
import { renderApp } from '../../test/render';

const summary = { body: { count: 4, average: 4.25, distribution: [0, 0, 1, 1, 2] } };
const list = {
    body: {
        items: [
            { id: 9, rating: 5, comment: 'Rất tốt', createdAt: '2026-12-01T08:00:00', published: false },
            { id: 8, rating: 3, comment: null, createdAt: null, published: false },
        ],
        page: 1,
        pageSize: 15,
        total: 2,
    },
};

describe('admin RatingsTab', () => {
    it('shows the average, the distribution and the comments', async () => {
        mockFetch({ 'GET /api/v1/admin/ratings/summary': summary, 'GET /api/v1/admin/ratings': list });
        renderApp(<RatingsTab />);

        expect(await screen.findByLabelText('Điểm trung bình 4.3 trên 5')).toHaveTextContent('4.3');
        expect(screen.getByText('4 đánh giá')).toBeInTheDocument();
        expect(await screen.findByText('Rất tốt')).toBeInTheDocument();
        expect(screen.getByText('Không có nhận xét.')).toBeInTheDocument();
        expect(screen.getByRole('img', { name: '5 trên 5 sao' })).toBeInTheDocument();
    });

    it('filters by star level on the server', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/ratings/summary': summary, 'GET /api/v1/admin/ratings': list });
        renderApp(<RatingsTab />);
        await screen.findByText('Rất tốt');

        await userEvent.click(screen.getByRole('button', { name: '3 sao' }));

        await waitFor(() => expect(calls.some((call) => call.path.endsWith('/ratings') && call.query.get('rating') === '3')).toBe(true));
    });

    it('shows a dash instead of an average when there are no ratings', async () => {
        mockFetch({
            'GET /api/v1/admin/ratings/summary': { body: { count: 0, average: 0, distribution: [0, 0, 0, 0, 0] } },
            'GET /api/v1/admin/ratings': { body: { items: [], page: 1, pageSize: 15, total: 0 } },
        });
        renderApp(<RatingsTab />);

        expect(await screen.findByText('Chưa có đánh giá')).toBeInTheDocument();
        expect(screen.getByLabelText(/Điểm trung bình/)).toHaveTextContent('—');
    });
});
