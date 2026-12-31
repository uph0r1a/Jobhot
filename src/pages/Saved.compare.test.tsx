import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import Saved from './Saved';
import { saveSession } from '../lib/auth';
import { mockFetch, paged, problem, type MockReply } from '../test/fetchMock';
import { renderApp } from '../test/render';

// NEW-161: compare two or three saved jobs on their public facts.
const saved = (id: number) => ({
    jobId: id,
    savedAt: null,
    daysLeft: null,
    listId: null,
    title: `Việc ${id}`,
    company: `Công ty ${id}`,
    location: 'Địa điểm cũ',
    salary: null,
    workType: 'Toàn thời gian',
    level: 'Nhân viên',
    logo: null,
    deadline: null,
});

const detail = (id: number, over: Record<string, unknown> = {}): MockReply => ({
    body: {
        job: {
            id,
            title: `Việc ${id}`,
            company: `Công ty ${id}`,
            location: `Tỉnh ${id}`,
            salary: `${id}0 - ${id}5 triệu`,
            workType: 'Bán thời gian',
            level: 'Nhân viên',
            logo: null,
            description: null,
            requirements: null,
            benefits: null,
            responsibilities: null,
            quantity: null,
            gender: null,
            experience: null,
            companyInfo: { website: null, size: null, field: null, address: null, description: null },
            companyVerified: false,
            requiresCv: false,
            isOpen: true,
            daysLeft: null,
            categoryId: null,
            categoryName: null,
            categoryIcon: null,
            applicants: null,
            status: 'active',
            createdAt: null,
            salaryMin: null,
            salaryMax: null,
            salaryCurrency: 'VND',
            salaryNegotiable: false,
            workMode: null,
            deadline: `2099-0${id}-15`,
            ...over,
        },
        relatedJobs: [],
    },
});

const Address = () => {
    const location = useLocation();
    return <output data-testid="address">{location.pathname + location.search + location.hash}</output>;
};

const open = async (ids: number[], routes: Record<string, MockReply | (() => MockReply)> = {}) => {
    saveSession({ role: 'user' });
    const calls = mockFetch({
        'GET /api/v1/me/saved-lists': { body: { lists: [], unsorted: 0 } },
        'GET /api/v1/me/saved-jobs': paged(ids.map(saved)),
        ...Object.fromEntries(ids.map((id) => [`GET /api/v1/jobs/${id}`, detail(id)])),
        ...routes,
    });
    renderApp(
        <>
            <Saved />
            <Address />
        </>,
    );
    await screen.findByText(`${ids.length} việc làm`);
    return calls;
};

const pick = (id: number) => userEvent.click(screen.getByRole('checkbox', { name: `So sánh: Việc ${id}` }));
const compare = () => userEvent.click(screen.getByRole('button', { name: /^So sánh \(/ }));

describe('Comparing saved jobs', () => {
    it('needs two jobs and allows no more than three', async () => {
        await open([1, 2, 3, 4]);
        const button = () => screen.getByRole('button', { name: /^So sánh \(/ });

        await pick(1);
        expect(button()).toBeDisabled();
        await pick(2);
        expect(button()).toBeEnabled();
        await pick(3);
        expect(screen.getByRole('checkbox', { name: 'So sánh: Việc 4' })).toBeDisabled();

        await pick(3);
        expect(screen.getByRole('checkbox', { name: 'So sánh: Việc 4' })).toBeEnabled();

        await userEvent.click(screen.getByRole('button', { name: 'Bỏ chọn' }));
        expect(screen.getByRole('checkbox', { name: 'So sánh: Việc 1' })).not.toBeChecked();
    });

    it('offers nothing to compare when only one job is saved', async () => {
        await open([1]);
        expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^So sánh/ })).not.toBeInTheDocument();
    });

    it('shows the current public facts side by side and keeps the address clean', async () => {
        const calls = await open([1, 2]);
        await pick(1);
        await pick(2);
        await compare();

        const table = await screen.findByRole('table');
        expect(await within(table).findByText('10 - 15 triệu')).toBeInTheDocument();
        expect(within(table).getByText('20 - 25 triệu')).toBeInTheDocument();
        expect(within(table).getByText('Tỉnh 1')).toBeInTheDocument();
        expect(within(table).getAllByText('Bán thời gian')).toHaveLength(2);
        expect(within(table).getByText('15/1/2099')).toBeInTheDocument();
        expect(within(table).getByRole('link', { name: 'Việc 1' })).toHaveAttribute('href', '/viec-lam/viec-1-1');
        expect(within(table).queryByText('Địa điểm cũ')).not.toBeInTheDocument();

        expect(screen.getByTestId('address')).toHaveTextContent(/^\/$/);
        const read = calls.filter((call) => call.path.startsWith('/api/v1/jobs/'));
        expect(read.map((call) => call.path).sort()).toEqual(['/api/v1/jobs/1', '/api/v1/jobs/2']);
        expect(read.every((call) => [...call.query.keys()].length === 0)).toBe(true);
    });

    it('says which facts a posting leaves out, and marks a passed closing date', async () => {
        await open([1, 2], { 'GET /api/v1/jobs/2': detail(2, { salary: null, deadline: '2001-03-04' }), 'GET /api/v1/jobs/1': detail(1, { deadline: null }) });
        await pick(1);
        await pick(2);
        await compare();

        const table = await screen.findByRole('table');
        expect(await within(table).findByText('Hết hạn')).toBeInTheDocument();
        expect(within(table).getByText('4/3/2001')).toBeInTheDocument();
        // salary of job 2 and closing date of job 1
        expect(within(table).getAllByText('Tin không ghi')).toHaveLength(2);
    });

    it('marks a posting that is no longer public and keeps the others', async () => {
        await open([1, 2], { 'GET /api/v1/jobs/2': problem(404, 'Không tìm thấy công việc.', 'job.not_found') });
        await pick(1);
        await pick(2);
        await compare();

        const table = await screen.findByRole('table');
        expect(await within(table).findByText('Tin không còn công khai')).toBeInTheDocument();
        expect(within(table).getByText('Việc 2')).toBeInTheDocument();
        expect(within(table).queryByRole('link', { name: 'Việc 2' })).not.toBeInTheDocument();
        expect(within(table).getByText('10 - 15 triệu')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Thử lại' })).not.toBeInTheDocument();
    });

    it('reports a failed read as a failure, not as a removed posting, and retries', async () => {
        let attempts = 0;
        await open([1, 2], {
            'GET /api/v1/jobs/2': () => (++attempts === 1 ? problem(500, 'Máy chủ gặp lỗi.', 'server.error') : detail(2)),
        });
        await pick(1);
        await pick(2);
        await compare();

        expect(await screen.findByText('Không tải được tin này')).toBeInTheDocument();
        expect(screen.queryByText('Tin không còn công khai')).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
        expect(await screen.findByText('20 - 25 triệu')).toBeInTheDocument();
    });

    it('drops a job from the selection when it is unsaved', async () => {
        saveSession({ role: 'user' });
        let rows = [1, 2, 3];
        mockFetch({
            'GET /api/v1/me/saved-lists': { body: { lists: [], unsorted: 0 } },
            'GET /api/v1/me/saved-jobs': () => paged(rows.map(saved)),
            'DELETE /api/v1/me/saved-jobs/1': () => {
                rows = [2, 3];
                return { status: 204 };
            },
        });
        renderApp(<Saved />);
        await screen.findByText('3 việc làm');
        await pick(1);
        await pick(2);
        expect(screen.getByRole('button', { name: /^So sánh \(/ })).toBeEnabled();

        await userEvent.click(screen.getByRole('button', { name: 'Bỏ lưu: Việc 1' }));
        await screen.findByText('2 việc làm');
        expect(screen.getByRole('button', { name: /^So sánh \(/ })).toBeDisabled();
    });
});
