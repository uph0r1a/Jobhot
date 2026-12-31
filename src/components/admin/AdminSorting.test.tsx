import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '../ui/Toast';
import JobsTab from './JobsTab';
import ActivityChart from './ActivityChart';
import { mockFetch } from '../../test/fetchMock';

const job = {
    id: 1,
    title: 'Kế toán',
    company: 'A',
    location: 'HN',
    workType: 'Full-time',
    level: 'Junior',
    salary: null,
    status: 'pending',
    createdAt: null,
    deadline: null,
    applicationCount: 0,
    categoryId: 1,
    categoryName: null,
    categoryIcon: null,
    rejectReason: null,
    screeningFlags: null,
    version: 'v1',
};

describe('admin console (UI-13)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('sorts on the server, and the pending queue starts with the oldest', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/jobs': { body: { items: [job], page: 1, pageSize: 20, total: 1 } } });
        render(
            <ToastProvider>
                <JobsTab stats={undefined} onChanged={() => {}} version={0} />
            </ToastProvider>,
        );
        const sorts = () => calls.map((c) => c.query.get('sort'));
        await screen.findByText('Kế toán');
        expect(sorts().at(-1)).toBe('-created');

        await userEvent.click(screen.getByRole('button', { name: 'Tiêu đề' }));
        await waitFor(() => expect(sorts().at(-1)).toBe('title'));
        expect(screen.getByRole('columnheader', { name: 'Tiêu đề' })).toHaveAttribute('aria-sort', 'ascending');

        await userEvent.click(screen.getByRole('button', { name: /Chờ duyệt/ }));
        await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Ngày đăng' })).toHaveAttribute('aria-sort', 'ascending'));
    });

    it('draws the monthly activity with the numbers also readable as a table', async () => {
        mockFetch({ 'GET /api/v1/admin/analytics': { body: { months: [{ month: '2026-12', users: 3, jobs: 2, applications: 5 }] } } });
        render(<ActivityChart />);
        const table = await screen.findByRole('table');
        expect(within(table).getByRole('row', { name: '12/2026 3 2 5' })).toBeInTheDocument();
    });
});
