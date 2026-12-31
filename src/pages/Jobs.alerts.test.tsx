import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';
import { mockFetch } from '../test/fetchMock';
import { jobDto } from '../test/dto';
import { clearSession, saveSession } from '../lib/auth';
import { rememberJob, readRecentJobs, MAX_RECENT_JOBS } from '../lib/recentJobs';
import Jobs from './Jobs';
import Unsubscribe from './Unsubscribe';

// FEAT-15: the alert button, searches kept on the account, recently viewed jobs and the unsubscribe page.
const list = { body: { items: [jobDto({ id: 1, title: 'Kế toán' })], page: 1, pageSize: 100, total: 1 } };
const row = { id: 5, label: '“kế”', query: 'keyword=k%E1%BA%BF', alerts: false };

const mount = (entry: string, page = <Jobs />) =>
    render(
        <MemoryRouter initialEntries={[entry]}>
            <AppProviders>{page}</AppProviders>
        </MemoryRouter>,
    );

afterEach(() => {
    clearSession();
    localStorage.clear();
});

describe('job alerts', () => {
    it('asks a visitor to sign in and stores nothing', async () => {
        const calls = mockFetch({ 'GET /api/v1/jobs': list });
        mount('/jobs?keyword=k%E1%BA%BF');
        await userEvent.click(await screen.findByRole('button', { name: 'Nhận email việc mới' }));
        expect(screen.getByRole('dialog', { name: 'Đăng nhập để tiếp tục' })).toBeInTheDocument();
        expect(calls.filter((call) => call.path.includes('saved-searches'))).toHaveLength(0);
    });

    it('saves a seeker’s search on the account with alerts on', async () => {
        saveSession({ role: 'user', name: 'An', email: 'an@example.com' });
        const calls = mockFetch({
            'GET /api/v1/jobs': list,
            'GET /api/v1/me/saved-searches': { body: [] },
            'POST /api/v1/me/saved-searches': { body: { ...row, alerts: true } },
        });
        mount('/jobs?keyword=k%E1%BA%BF');
        await userEvent.click(await screen.findByRole('button', { name: 'Nhận email việc mới' }));
        await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ query: 'keyword=k%E1%BA%BF', label: '“kế”', alerts: true }));
        expect(localStorage.getItem('jobhot:saved-searches')).toBeNull();
    });

    it('turns the alerts of a saved search on from its bell', async () => {
        saveSession({ role: 'user', name: 'An', email: 'an@example.com' });
        const calls = mockFetch({
            'GET /api/v1/jobs': list,
            'GET /api/v1/me/saved-searches': { body: [row] },
            'PUT /api/v1/me/saved-searches/5/alerts': { body: { ...row, alerts: true } },
        });
        mount('/jobs');
        const bell = await screen.findByRole('button', { name: 'Email việc mới cho “kế”' });
        expect(bell).toHaveAttribute('aria-pressed', 'false');
        await userEvent.click(bell);
        await waitFor(() => expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({ alerts: true }));
    });

    it('offers an employer no alerts', async () => {
        saveSession({ role: 'employer', name: 'B', email: 'b@example.com' });
        mockFetch({ 'GET /api/v1/jobs': list });
        mount('/jobs?keyword=k%E1%BA%BF');
        expect(await screen.findByRole('button', { name: 'Lưu tìm kiếm' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Nhận email việc mới' })).not.toBeInTheDocument();
    });
});

describe('recently viewed', () => {
    it('keeps the newest first without repeats, and can be cleared from the page', async () => {
        for (let id = 1; id <= 8; id += 1) rememberJob({ id, title: `Việc ${id}`, company: 'A' });
        rememberJob({ id: 4, title: 'Việc 4', company: 'A' });
        expect(readRecentJobs().map((job) => job.id)).toEqual([4, 8, 7, 6, 5, 3]);
        expect(readRecentJobs()).toHaveLength(MAX_RECENT_JOBS);
        mockFetch({ 'GET /api/v1/jobs': list });
        mount('/jobs');
        expect(screen.getByRole('link', { name: 'Việc 4 · A' })).toHaveAttribute('href', '/viec-lam/viec-4-4');
        await userEvent.click(screen.getByRole('button', { name: 'Xóa lịch sử' }));
        expect(readRecentJobs()).toEqual([]);
    });
});

describe('unsubscribe page', () => {
    it('changes nothing until the button is pressed', async () => {
        const calls = mockFetch({ 'POST /api/v1/alerts/unsubscribe': { status: 204 } });
        mount('/alerts/unsubscribe?s=5&t=abc', <Unsubscribe />);
        expect(calls).toHaveLength(0);
        await userEvent.click(screen.getByRole('button', { name: 'Ngừng nhận email' }));
        expect(await screen.findByText(/sẽ không nhận email/)).toBeInTheDocument();
        expect(calls[0]?.body).toEqual({ id: 5, token: 'abc' });
    });

    it('says when the link is incomplete', () => {
        mockFetch({});
        mount('/alerts/unsubscribe', <Unsubscribe />);
        expect(screen.getByRole('alert')).toHaveTextContent('không đầy đủ');
    });
});
