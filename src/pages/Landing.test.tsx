import { afterEach, describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import Landing from './Landing';
import { saveSession } from '../lib/auth';
import { mockFetch } from '../test/fetchMock';
import { renderApp } from '../test/render';

afterEach(() => localStorage.clear());

const latest = { title: 'Việc mới nhất', company: 'Nhà A', status: 'active' };
const picked = { id: 7, title: 'Việc gợi ý riêng', company: 'Nhà B', workType: 'Toàn thời gian', level: 'Junior', status: 'active' };

const routes = (recommended: { status?: number; body?: unknown }) => ({
    'GET /api/v1/jobs': { body: { items: [{ id: 1, ...latest }], page: 1, pageSize: 100, total: 1 } },
    'GET /api/v1/categories': { body: [] },
    'GET /api/v1/me/saved-jobs': { body: [] },
    'GET /api/v1/me/recommended-jobs': recommended,
});

describe('Landing — the list below the search box', () => {
    it('shows the latest jobs to a visitor and never calls the recommendation endpoint', async () => {
        const calls = mockFetch(routes({ body: [picked] }));
        renderApp(<Landing />);

        expect(await screen.findByText('Việc mới nhất')).toBeInTheDocument();
        expect(screen.getByText('Mới đăng gần đây')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Xem tất cả' })).toHaveAttribute('href', '/jobs');
        expect(calls.some((c) => c.path.endsWith('/recommended-jobs'))).toBe(false);
    });

    it('shows a signed-in seeker the jobs picked for them, under their own heading', async () => {
        saveSession({ token: 't', role: 'user' });
        mockFetch(routes({ body: [picked] }));
        renderApp(<Landing />);

        expect(await screen.findByText('Việc gợi ý riêng')).toBeInTheDocument();
        expect(screen.getByText('Gợi ý cho bạn')).toBeInTheDocument();
        expect(screen.queryByText('Việc mới nhất')).not.toBeInTheDocument();
    });

    it('falls back to the latest jobs when the recommendation call fails', async () => {
        saveSession({ token: 't', role: 'user' });
        mockFetch(routes({ status: 500, body: { detail: 'x' } }));
        renderApp(<Landing />);

        expect(await screen.findByText('Việc mới nhất')).toBeInTheDocument();
        expect(screen.getByText('Mới đăng gần đây')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Xem tất cả' })).toHaveAttribute('href', '/jobs');
    });

    it('falls back when there is nothing to recommend', async () => {
        saveSession({ token: 't', role: 'user' });
        mockFetch(routes({ body: [] }));
        renderApp(<Landing />);

        expect(await screen.findByText('Việc mới nhất')).toBeInTheDocument();
    });

    it('does not ask an employer for recommendations', async () => {
        saveSession({ token: 't', role: 'employer' });
        const calls = mockFetch(routes({ body: [picked] }));
        renderApp(<Landing />);

        expect(await screen.findByText('Việc mới nhất')).toBeInTheDocument();
        expect(calls.some((c) => c.path.endsWith('/recommended-jobs'))).toBe(false);
    });
});
