import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Saved from './Saved';
import Applications from './Applications';
import { saveSession } from '../lib/auth';
import { mockFetch, paged } from '../test/fetchMock';
import { renderApp } from '../test/render';

// API-01: the seeker's two lists are paged. The page asks for one page, shows the total, and the pager asks for the next.
const saved = (id: number) => ({
    jobId: id,
    savedAt: null,
    daysLeft: null,
    listId: null,
    title: `Việc ${id}`,
    company: 'Công ty',
    location: 'Hà Nội',
    salary: null,
    workType: 'Toàn thời gian',
    level: 'Nhân viên',
    logo: null,
    deadline: null,
});
const applied = (id: number) => ({
    id,
    jobId: id,
    status: 'new',
    appliedAt: null,
    closed: false,
    title: `Đơn ${id}`,
    company: 'Công ty',
    location: 'Hà Nội',
    salary: null,
    logo: null,
    history: [],
    unread: false,
    canMessage: true,
});

describe('Saved jobs page', () => {
    it('asks for page 1 of 20, shows the total, and Sau loads page 2', async () => {
        saveSession({ role: 'user' });
        const calls = mockFetch({
            'GET /api/v1/me/saved-lists': { body: { lists: [], unsorted: 0 } },
            'GET /api/v1/me/saved-jobs': (request) =>
                request.query.get('page') === '2' ? paged([saved(21)], { total: 21, page: 2, pageSize: 20 }) : paged([saved(1), saved(2)], { total: 21, pageSize: 20 }),
        });
        renderApp(<Saved />);

        expect(await screen.findByText('21 việc làm')).toBeInTheDocument();
        expect(calls.some((call) => call.query.get('page') === '1' && call.query.get('pageSize') === '20')).toBe(true);

        await userEvent.click(screen.getByRole('button', { name: /Sau/ }));
        expect(await screen.findByText('Việc 21')).toBeInTheDocument();
        expect(calls.some((call) => call.query.get('page') === '2')).toBe(true);
    });
});

describe('Applications page', () => {
    it('shows the total and pages with the pager', async () => {
        saveSession({ role: 'user' });
        const calls = mockFetch({
            'GET /api/v1/me/applications': (request) =>
                request.query.get('page') === '2' ? paged([applied(21)], { total: 21, page: 2, pageSize: 20 }) : paged([applied(1)], { total: 21, pageSize: 20 }),
        });
        renderApp(<Applications />);

        expect(await screen.findByText('21 đơn')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Sau/ }));

        await waitFor(() => expect(calls.some((call) => call.query.get('page') === '2')).toBe(true));
        expect(await screen.findByText('Đơn 21')).toBeInTheDocument();
    });
});
