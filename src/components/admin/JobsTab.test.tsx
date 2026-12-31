import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JobsTab from './JobsTab';
import { mockFetch, problem } from '../../test/fetchMock';
import { renderApp } from '../../test/render';
import type { AdminJobRow, AdminStatsDto } from '../../types/rest';

const pending: AdminJobRow = {
    id: 21,
    title: 'Kế toán trưởng',
    company: 'Acme',
    location: 'Hà Nội',
    workType: 'Full-time',
    level: 'Manager',
    salary: null,
    status: 'pending',
    createdAt: '2026-12-01T00:00:00',
    deadline: '2099-01-01',
    applicationCount: 0,
    rejectReason: null,
    screeningFlags: null,
    version: 'v1',
    categoryId: null,
    categoryName: null,
    categoryIcon: null,
};
const stats: AdminStatsDto = {
    totalJobs: 5,
    activeJobs: 2,
    pendingJobs: 1,
    totalUsers: 0,
    totalEmployers: 0,
    totalSeekers: 0,
    totalCategories: 0,
    totalApplications: 0,
    categoryStats: [],
    openJobs: 2,
};
const list = (items: AdminJobRow[]) => ({ body: { items, page: 1, pageSize: 15, total: items.length } });

describe('admin JobsTab', () => {
    it('shows the status counts from the stats on the filter pills', async () => {
        mockFetch({ 'GET /api/v1/admin/jobs': list([pending]) });
        renderApp(<JobsTab stats={stats} onChanged={() => undefined} version={0} />);

        expect(await screen.findByRole('button', { name: /Chờ duyệt\s*\(1\)/ })).toBeInTheDocument();
        // NEW-52: no count for closed: the stats do not tell closed and rejected apart.
        expect(screen.getByRole('button', { name: 'Đã đóng' })).toBeInTheDocument();
    });

    it('rejects a pending job with the typed reason (NEW-52)', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/jobs': list([pending]), 'POST /api/v1/admin/jobs/21/reject': { status: 204 } });
        renderApp(<JobsTab stats={stats} onChanged={() => undefined} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Từ chối' }));
        await userEvent.type(screen.getByLabelText(/Lý do từ chối/), 'Thiếu mức lương');
        await userEvent.click(screen.getByRole('button', { name: 'Từ chối bài đăng' }));

        await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ reason: 'Thiếu mức lương', version: 'v1' }));
    });

    it('approves a pending job through the approve route — the step that makes it public', async () => {
        const onChanged = vi.fn();
        const calls = mockFetch({ 'GET /api/v1/admin/jobs': list([pending]), 'POST /api/v1/admin/jobs/21/approve': { status: 204 } });
        renderApp(<JobsTab stats={stats} onChanged={onChanged} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: /Duyệt/ }));

        await waitFor(() => expect(onChanged).toHaveBeenCalled());
        expect(calls.some((call) => call.method === 'POST' && call.path === '/api/v1/admin/jobs/21/approve')).toBe(true);
    });

    it('refreshes the list when somebody else already approved the job (409)', async () => {
        const onChanged = vi.fn();
        mockFetch({ 'GET /api/v1/admin/jobs': list([pending]), 'POST /api/v1/admin/jobs/21/approve': problem(409, 'Tin tuyển dụng này đã được duyệt.', 'job.already_active') });
        renderApp(<JobsTab stats={stats} onChanged={onChanged} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: /Duyệt/ }));

        expect(await screen.findByText('Tin tuyển dụng này đã được duyệt.')).toBeInTheDocument();
        expect(onChanged).toHaveBeenCalled();
    });

    it('offers no bulk selection in the read-only archive (FEAT-10 with FEAT-11)', async () => {
        mockFetch({ 'GET /api/v1/admin/jobs': list([pending]) });
        renderApp(<JobsTab stats={stats} onChanged={vi.fn()} version={0} />);

        expect(await screen.findAllByRole('checkbox')).toHaveLength(2);
        await userEvent.click(screen.getByRole('button', { name: 'Lưu trữ' }));
        await waitFor(() => expect(screen.queryAllByRole('checkbox')).toHaveLength(0));
        expect(screen.queryByRole('group', { name: 'Thao tác hàng loạt' })).not.toBeInTheDocument();
    });

    it('says how many applications a deletion keeps', async () => {
        mockFetch({ 'GET /api/v1/admin/jobs': list([{ ...pending, applicationCount: 4 }]) });
        renderApp(<JobsTab stats={stats} onChanged={() => undefined} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Xóa' }));

        expect(await screen.findByText(/4 hồ sơ ứng tuyển/)).toBeInTheDocument();
    });
});
