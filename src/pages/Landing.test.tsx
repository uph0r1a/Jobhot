import { afterEach, describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import Landing from './Landing';
import { saveSession } from '../lib/auth';
import { mockFetch } from '../test/fetchMock';
import { renderApp } from '../test/render';

afterEach(() => localStorage.clear());

const latest = { title: 'Việc mới nhất', company: 'Nhà A', status: 'active' };
const picked = { id: 7, title: 'Việc gợi ý riêng', company: 'Nhà B', workType: 'Toàn thời gian', level: 'Junior', status: 'active' };

const routes = (recommended: { status?: number; body?: unknown }): Record<string, { status?: number; body?: unknown }> => ({
    'GET /api/v1/jobs': { body: { items: [{ id: 1, ...latest }], page: 1, pageSize: 100, total: 1 } },
    'GET /api/v1/categories': { body: { items: [], page: 1, pageSize: 50, total: 0 } },
    'GET /api/v1/stats': { status: 500, body: { detail: 'x' } },
    'GET /api/v1/ratings/featured': { status: 404, body: { detail: 'x' } },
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

    it('puts the jobs in the hero panel of the frame, with the link to all of them', async () => {
        mockFetch(routes({ body: [picked] }));
        renderApp(<Landing />);

        const panel = await screen.findByRole('region', { name: 'Mới đăng gần đây' });
        expect(within(panel).getByText('Việc mới nhất')).toBeInTheDocument();
        expect(within(panel).getByRole('link', { name: 'Xem tất cả' })).toHaveAttribute('href', '/jobs');
        expect(document.querySelector('img[src="/job-search.webp"]')).toBeNull();
    });

    it('shows a signed-in seeker the jobs picked for them, under their own heading', async () => {
        saveSession({ role: 'user' });
        mockFetch(routes({ body: [picked] }));
        renderApp(<Landing />);

        expect(await screen.findByText('Việc gợi ý riêng')).toBeInTheDocument();
        expect(screen.getByText('Gợi ý cho bạn')).toBeInTheDocument();
        expect(screen.queryByText('Việc mới nhất')).not.toBeInTheDocument();
    });

    it('falls back to the latest jobs when the recommendation call fails', async () => {
        saveSession({ role: 'user' });
        mockFetch(routes({ status: 500, body: { detail: 'x' } }));
        renderApp(<Landing />);

        expect(await screen.findByText('Việc mới nhất')).toBeInTheDocument();
        expect(screen.getByText('Mới đăng gần đây')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Xem tất cả' })).toHaveAttribute('href', '/jobs');
    });

    it('falls back when there is nothing to recommend', async () => {
        saveSession({ role: 'user' });
        mockFetch(routes({ body: [] }));
        renderApp(<Landing />);

        expect(await screen.findByText('Việc mới nhất')).toBeInTheDocument();
    });

    it('does not ask an employer for recommendations', async () => {
        saveSession({ role: 'employer' });
        const calls = mockFetch(routes({ body: [picked] }));
        renderApp(<Landing />);

        expect(await screen.findByText('Việc mới nhất')).toBeInTheDocument();
        expect(calls.some((c) => c.path.endsWith('/recommended-jobs'))).toBe(false);
    });
});

// UI-07: real numbers, employers, how it works, testimonials, and the two calls to action.
describe('Landing — the sections below the hero (UI-07)', () => {
    const jobs = [
        { id: 1, title: 'Việc 1', company: 'Nhà A', status: 'active' },
        { id: 2, title: 'Việc 2', company: 'Nhà A', status: 'active' },
        { id: 3, title: 'Việc 3', company: 'Nhà B', status: 'active' },
        { id: 4, title: 'Việc ẩn', company: 'Nhà C', status: 'closed' },
    ];
    const open = (extra: Record<string, { status?: number; body?: unknown }> = {}) => {
        mockFetch({ ...routes({ body: [] }), 'GET /api/v1/jobs': { body: { items: jobs, page: 1, pageSize: 6, total: 4 } }, ...extra });
        return renderApp(<Landing />);
    };

    it('shows the numbers the API returns, and leaves out a zero', async () => {
        open({ 'GET /api/v1/stats': { body: { jobs: 1234, companies: 0, candidates: 56 } } });
        const stats = await screen.findByRole('region', { name: 'JobHot trong số liệu' });
        expect(within(stats).getByText('1.234')).toBeInTheDocument();
        expect(within(stats).getByText('việc làm đang tuyển')).toBeInTheDocument();
        expect(within(stats).getByText('56')).toBeInTheDocument();
        expect(within(stats).queryByText('nhà tuyển dụng')).not.toBeInTheDocument();
    });

    it('shows no figures at all when the stats call fails', async () => {
        open();
        await screen.findByText('Việc 1');
        expect(screen.queryByRole('region', { name: 'JobHot trong số liệu' })).not.toBeInTheDocument();
    });

    it('lists each employer once, from public jobs only, busiest first, each linking to its jobs', async () => {
        open();
        const section = await screen.findByRole('region', { name: 'Đang tuyển gần đây' });
        const links = within(section).getAllByRole('link', { name: /Nhà/ });
        expect(links.map((a) => a.textContent)).toEqual([expect.stringContaining('Nhà A'), expect.stringContaining('Nhà B')]);
        expect(links[0]).toHaveAttribute('href', '/jobs?keyword=Nh%C3%A0%20A');
        expect(within(section).getByText('2 việc mới đăng')).toBeInTheDocument();
        expect(within(section).queryByText(/Nhà C/)).not.toBeInTheDocument();
    });

    it('explains the three steps and offers a visitor the sign-up', async () => {
        open();
        const steps = await screen.findByRole('region', { name: 'Tìm việc trong ba bước' });
        expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
        expect(within(steps).getByRole('link', { name: 'Tạo tài khoản tìm việc' })).toHaveAttribute('href', '/register');
        expect(screen.getByRole('link', { name: 'Đăng tin tuyển dụng' })).toHaveAttribute('href', '/register');
    });

    it('sends a signed-in person to the jobs instead of the sign-up', async () => {
        saveSession({ role: 'user' });
        open({ 'GET /api/v1/me/recommended-jobs': { body: [] } });
        const steps = await screen.findByRole('region', { name: 'Tìm việc trong ba bước' });
        expect(within(steps).getByRole('link', { name: 'Xem việc làm' })).toHaveAttribute('href', '/jobs');
        expect(within(steps).queryByRole('link', { name: /Tạo tài khoản/ })).not.toBeInTheDocument();
    });

    it('shows the published ratings as text, with the stars read out', async () => {
        open({
            'GET /api/v1/ratings/featured': {
                body: [
                    { id: 1, rating: 5, comment: 'Tìm được việc trong một tuần <b>x</b>', createdAt: '2026-12-01' },
                    { id: 2, rating: 4, comment: '   ', createdAt: '2026-12-02' },
                ],
            },
        });
        const section = await screen.findByRole('region', { name: 'Người dùng nói gì' });
        expect(within(section).getAllByRole('listitem')).toHaveLength(1);
        expect(within(section).getByText('Tìm được việc trong một tuần <b>x</b>')).toBeInTheDocument();
        expect(within(section).getByRole('img', { name: '5 trên 5 sao' })).toBeInTheDocument();
        expect(section.querySelector('b')).toBeNull();
    });

    it('has no testimonials section when there is nothing real to show', async () => {
        open();
        await screen.findByText('Việc 1');
        expect(screen.queryByRole('region', { name: 'Người dùng nói gì' })).not.toBeInTheDocument();
    });

    it('lists only industries that have a public job, and hides the list when none has (BUG-34)', async () => {
        const withCategories = (body: unknown) => ({ ...routes({ body: [] }), 'GET /api/v1/categories': { body: { items: body, page: 1, pageSize: 50, total: (body as unknown[]).length } } });
        mockFetch(
            withCategories([
                { id: 1, name: 'Công nghệ thông tin', icon: null, jobCount: 3 },
                { id: 2, name: 'Thiết kế', icon: null, jobCount: 0 },
            ]),
        );
        const first = renderApp(<Landing />);
        expect(await screen.findByText('Công nghệ thông tin')).toBeInTheDocument();
        expect(screen.getByText('3 việc')).toBeInTheDocument();
        expect(screen.queryByText('Thiết kế')).not.toBeInTheDocument();
        expect(screen.queryByText('0 việc')).not.toBeInTheDocument();
        first.unmount();

        mockFetch(withCategories([{ id: 2, name: 'Thiết kế', icon: null, jobCount: 0 }]));
        renderApp(<Landing />);
        expect(await screen.findByText('Việc mới nhất')).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Ngành đang tuyển nhiều' })).not.toBeInTheDocument();
    });
});
