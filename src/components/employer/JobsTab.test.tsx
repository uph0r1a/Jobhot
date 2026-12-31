import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JobsTab from './JobsTab';
import { mockFetch, problem } from '../../test/fetchMock';
import { renderApp } from '../../test/render';
import { MemoryRouter } from 'react-router-dom';
import AppProviders from '../../providers/AppProviders';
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
    rejectReason: null,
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

    it('shows why a job was rejected and offers to resubmit it (NEW-52)', async () => {
        mockFetch({ 'GET /api/v1/employer/jobs': page([job({ status: 'rejected', rejectReason: 'Thiếu mức lương' })]) });
        renderApp(<JobsTab onChanged={() => undefined} version={0} />);

        expect(await screen.findByText(/Lý do từ chối: Thiếu mức lương/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Gửi duyệt lại' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Đóng tin' })).not.toBeInTheDocument();
    });

    it('shows the real category and posting date (FEAT-30)', async () => {
        mockFetch({ 'GET /api/v1/employer/jobs': page([job({ categoryName: 'Kế toán', createdAt: '2026-12-01T09:00:00' })]) });
        renderApp(<JobsTab onChanged={() => undefined} version={0} />);

        expect(await screen.findByText('Kế toán · Đăng ngày 1/12/2026')).toBeInTheDocument();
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
            'GET /api/v1/employer/jobs': page([job({ applicationCount: 2, rejectReason: null })]),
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

    it('opens a copy of a posting as an unsaved new one (NEW-173)', async () => {
        const detail = {
            ...{ id: 1, title: 'Frontend Dev', company: 'Acme', location: 'Hà Nội', workType: 'Full-time', level: 'Nhân viên', status: 'closed', logo: null },
            ...{ salary: '20 triệu', salaryMin: null, salaryMax: null, salaryCurrency: 'VND', salaryNegotiable: false, workMode: null },
            ...{ description: 'Mô tả', requirements: null, benefits: null, responsibilities: null, quantity: null, gender: null, experience: null },
            ...{ categoryId: null, categoryName: null, categoryIcon: null, applicants: 4, deadline: '2020-01-01', createdAt: null },
            companyInfo: { website: null, size: null, field: null, address: null, description: null },
            companyVerified: false,
            requiresCv: false,
            isOpen: true,
            daysLeft: null,
        };
        const calls = mockFetch({
            'GET /api/v1/employer/jobs': page([job({ status: 'closed' })]),
            'GET /api/v1/employer/jobs/1': { body: detail },
            'GET /api/v1/categories': { body: [] },
        });
        renderApp(<JobsTab onChanged={() => undefined} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Sao chép tin Frontend Dev' }));

        const dialog = await screen.findByRole('dialog', { name: 'Sao chép tin tuyển dụng' });
        expect(within(dialog).getByLabelText(/Tiêu đề công việc/)).toHaveValue('Frontend Dev');
        expect(within(dialog).getByLabelText(/Hạn nộp hồ sơ/)).toHaveValue('');
        expect(calls.filter((call) => call.method !== 'GET')).toHaveLength(0);
    });

    // NEW-174: rows of an earlier answer must not pass for the answer to what is selected now.
    const failing = () => problem(500, 'Máy chủ gặp lỗi.', 'server.error');

    it('clears the old rows and offers a retry when a changed filter fails to load', async () => {
        let closedWorks = false;
        mockFetch({
            'GET /api/v1/employer/jobs': ({ query }) => (query.get('status') !== 'closed' ? page([job({})]) : closedWorks ? page([job({ id: 2, title: 'Tin đã đóng', status: 'closed' })]) : failing()),
        });
        renderApp(<JobsTab onChanged={() => undefined} version={0} />);
        await screen.findByText('Frontend Dev');

        await userEvent.click(screen.getByRole('button', { name: 'Đã đóng' }));

        expect(await screen.findByText('Máy chủ gặp lỗi.')).toBeInTheDocument();
        expect(screen.queryByText('Frontend Dev')).not.toBeInTheDocument();
        expect(screen.queryByText('1 tin tuyển dụng')).not.toBeInTheDocument();

        closedWorks = true;
        await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
        expect(await screen.findByText('Tin đã đóng')).toBeInTheDocument();
        expect(screen.queryByText('Máy chủ gặp lỗi.')).not.toBeInTheDocument();
    });

    it('keeps the rows but says they are old when the same filter fails to refresh', async () => {
        let broken = false;
        mockFetch({ 'GET /api/v1/employer/jobs': () => (broken ? failing() : page([job({})])) });
        const view = (version: number) => (
            <MemoryRouter>
                <AppProviders>
                    <JobsTab onChanged={() => undefined} version={version} />
                </AppProviders>
            </MemoryRouter>
        );
        const { rerender } = render(view(0));
        await screen.findByText('Frontend Dev');

        broken = true;
        rerender(view(1));

        expect(await screen.findByRole('alert')).toHaveTextContent('Danh sách dưới đây có thể đã cũ');
        expect(screen.getByRole('alert')).toHaveTextContent('Máy chủ gặp lỗi.');
        expect(screen.getByText('Frontend Dev')).toBeInTheDocument();

        broken = false;
        await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    });
});
