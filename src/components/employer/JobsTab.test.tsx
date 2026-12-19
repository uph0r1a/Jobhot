import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JobsTab from './JobsTab';
import { mockFetch, problem } from '../../test/fetchMock';
import { renderApp } from '../../test/render';
import type { EmployerJobSummary } from '../../types/rest';

const job = (overrides: Partial<EmployerJobSummary>): EmployerJobSummary => ({
    id: 1,
    title: 'Frontend Dev',
    location: 'Hà Nội',
    workType: 'Full-time',
    level: 'Nhân viên',
    salary: '20 triệu',
    status: 'active',
    deadline: '2099-01-01',
    createdAt: '2026-12-01T00:00:00',
    categoryName: null,
    applicationCount: 0,
    ...overrides,
});

const page = (items: EmployerJobSummary[]) => ({ body: { items, page: 1, pageSize: 10, total: items.length } });

describe('employer JobsTab', () => {
    it('lists the employer jobs with their status', async () => {
        mockFetch({
            'GET /api/v1/employer/jobs': page([job({ id: 1 }), job({ id: 2, title: 'QA Engineer', status: 'pending' })]),
            'GET /api/v1/categories': { body: [] },
        });
        renderApp(<JobsTab onChanged={() => undefined} version={0} />);

        expect(await screen.findByText('Frontend Dev')).toBeInTheDocument();
        expect(screen.getByText('QA Engineer')).toBeInTheDocument();
        expect(screen.getByText(/chưa hiển thị công khai/)).toBeInTheDocument();
        expect(screen.getAllByText('Chờ duyệt').length).toBeGreaterThan(0);
    });

    it('asks the server for the chosen status', async () => {
        const calls = mockFetch({ 'GET /api/v1/employer/jobs': page([]), 'GET /api/v1/categories': { body: [] } });
        renderApp(<JobsTab onChanged={() => undefined} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Đã đóng' }));

        await waitFor(() => expect(calls.some((call) => call.query.get('status') === 'closed')).toBe(true));
    });

    it('closes a job through the API and tells the parent', async () => {
        const onChanged = vi.fn();
        const calls = mockFetch({
            'GET /api/v1/employer/jobs': page([job({})]),
            'GET /api/v1/categories': { body: [] },
            'POST /api/v1/employer/jobs/1/close': { status: 204 },
        });
        renderApp(<JobsTab onChanged={onChanged} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Đóng tin' }));

        await waitFor(() => expect(onChanged).toHaveBeenCalled());
        expect(calls.some((call) => call.method === 'POST' && call.path.endsWith('/1/close'))).toBe(true);
        expect(await screen.findByText('Đã đóng tin tuyển dụng')).toBeInTheDocument();
    });

    it('shows the API reason when a job with applicants cannot be deleted', async () => {
        const onChanged = vi.fn();
        mockFetch({
            'GET /api/v1/employer/jobs': page([job({ applicationCount: 2 })]),
            'GET /api/v1/categories': { body: [] },
            'DELETE /api/v1/employer/jobs/1': problem(409, 'Không thể xóa tin đã có ứng viên. Hãy đóng tin thay vì xóa.', 'job.has_applications'),
        });
        renderApp(<JobsTab onChanged={onChanged} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Xóa tin Frontend Dev' }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.click(within(dialog).getByRole('button', { name: 'Xóa' }));

        expect(await screen.findByText('Không thể xóa tin đã có ứng viên. Hãy đóng tin thay vì xóa.')).toBeInTheDocument();
        expect(onChanged).not.toHaveBeenCalled();
    });

    it('offers a retry when loading fails', async () => {
        let fail = true;
        mockFetch({
            'GET /api/v1/employer/jobs': () => (fail ? problem(500, 'Máy chủ gặp lỗi.', 'x') : page([job({})])),
            'GET /api/v1/categories': { body: [] },
        });
        renderApp(<JobsTab onChanged={() => undefined} version={0} />);

        expect(await screen.findByText('Máy chủ gặp lỗi.')).toBeInTheDocument();
        fail = false;
        await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

        expect(await screen.findByText('Frontend Dev')).toBeInTheDocument();
    });
});
