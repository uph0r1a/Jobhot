import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CandidatesTab from './CandidatesTab';
import { splitSkills } from './CandidateDialog';
import { mockFetch, problem } from '../../test/fetchMock';
import { renderApp } from '../../test/render';
import type { Applicant } from '../../types/rest';

const applicant: Applicant = {
    coverLetter: null,
    applicationId: 11,
    jobId: 1,
    jobTitle: 'Frontend Dev',
    status: 'new',
    appliedAt: '2026-12-02T10:00:00',
    userId: 5,
    fullName: 'Nguyễn Văn An',
    email: 'an@example.com',
    phone: '0901234567',
    address: 'Hà Nội',
    position: 'Developer',
    experience: '2-3 năm',
    skills: 'React, TypeScript ; SQL',
    hasCv: true,
    cvName: 'cv-an.pdf',
    note: null,
};

const routes = (overrides: Record<string, Parameters<typeof mockFetch>[0][string]> = {}) => ({
    'GET /api/v1/employer/jobs': { body: { items: [], page: 1, pageSize: 100, total: 0 } },
    'GET /api/v1/employer/applications': { body: { items: [applicant], page: 1, pageSize: 10, total: 1 } },
    ...overrides,
});

describe('splitSkills', () => {
    it('splits on commas, semicolons and new lines', () => {
        expect(splitSkills('React, TypeScript ; SQL\nGo')).toEqual(['React', 'TypeScript', 'SQL', 'Go']);
        expect(splitSkills(null)).toEqual([]);
    });
});

describe('employer CandidatesTab', () => {
    it('changes several applications at once (FEAT-02)', async () => {
        const calls = mockFetch(routes({ 'POST /api/v1/employer/applications/status': { body: { changed: 1, skipped: 0 } } }));
        renderApp(<CandidatesTab onChanged={() => undefined} version={0} />);

        await userEvent.click(await screen.findByLabelText('Chọn Nguyễn Văn An'));
        await userEvent.selectOptions(screen.getByLabelText('Trạng thái mới cho đơn đã chọn'), 'rejected');
        await userEvent.click(screen.getByRole('button', { name: 'Áp dụng' }));

        await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ ids: [11], status: 'rejected' }));
    });

    it('saves a note and e-mails the candidate (FEAT-02)', async () => {
        const calls = mockFetch(routes({ 'PUT /api/v1/employer/applications/11/note': { status: 204 }, 'POST /api/v1/employer/applications/11/email': { status: 204 } }));
        renderApp(<CandidatesTab onChanged={() => undefined} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Xem hồ sơ' }));
        await userEvent.type(screen.getByLabelText(/Ghi chú riêng/), 'Gọi lại');
        await userEvent.click(screen.getByRole('button', { name: 'Lưu ghi chú' }));
        await userEvent.type(screen.getByLabelText(/Nội dung thư/), 'Chào bạn');
        await userEvent.click(screen.getByRole('button', { name: 'Gửi email' }));

        await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toMatchObject({ message: 'Chào bạn' }));
        expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({ note: 'Gọi lại' });
    });

    it('hides the CV and the e-mail form once the application is withdrawn', async () => {
        mockFetch(routes({ 'GET /api/v1/employer/applications': { body: { items: [{ ...applicant, status: 'withdrawn', hasCv: false, cvName: null }], page: 1, pageSize: 10, total: 1 } } }));
        renderApp(<CandidatesTab onChanged={() => undefined} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Xem hồ sơ' }));

        expect(screen.getByText('Ứng viên đã rút đơn, CV đã được ẩn.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Tải CV|Gửi email/ })).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Chọn Nguyễn Văn An')).not.toBeInTheDocument();
    });

    it('lists applicants from the server', async () => {
        mockFetch(routes());
        renderApp(<CandidatesTab onChanged={() => undefined} version={0} />);

        expect(await screen.findByText('Nguyễn Văn An')).toBeInTheDocument();
        expect(screen.getByText('React')).toBeInTheDocument();
        expect(screen.getByText('1 ứng viên')).toBeInTheDocument();
    });

    it('changes the status with PATCH and refreshes the counters', async () => {
        const onChanged = vi.fn();
        const calls = mockFetch(routes({ 'PATCH /api/v1/employer/applications/11': { status: 204 } }));
        renderApp(<CandidatesTab onChanged={onChanged} version={0} />);

        await userEvent.selectOptions(await screen.findByLabelText('Trạng thái của Nguyễn Văn An'), 'shortlisted');

        await waitFor(() => expect(onChanged).toHaveBeenCalled());
        expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ status: 'shortlisted' });
    });

    it('reports a failed status change and does not refresh', async () => {
        const onChanged = vi.fn();
        mockFetch(routes({ 'PATCH /api/v1/employer/applications/11': problem(404, 'Không tìm thấy hồ sơ ứng tuyển.', 'application.not_found') }));
        renderApp(<CandidatesTab onChanged={onChanged} version={0} />);

        await userEvent.selectOptions(await screen.findByLabelText('Trạng thái của Nguyễn Văn An'), 'rejected');

        expect(await screen.findByText('Không tìm thấy hồ sơ ứng tuyển.')).toBeInTheDocument();
        expect(onChanged).not.toHaveBeenCalled();
    });

    it('opens the profile with a CV download button', async () => {
        mockFetch(routes());
        renderApp(<CandidatesTab onChanged={() => undefined} version={0} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Xem hồ sơ' }));

        expect(await screen.findByText('an@example.com')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Tải CV/ })).toBeInTheDocument();
    });

    it('filters by status on the server', async () => {
        const calls = mockFetch(routes());
        renderApp(<CandidatesTab onChanged={() => undefined} version={0} />);
        await screen.findByText('Nguyễn Văn An');

        await userEvent.selectOptions(screen.getByLabelText('Lọc theo trạng thái'), 'shortlisted');

        await waitFor(() => expect(calls.some((call) => call.path.endsWith('/applications') && call.query.get('status') === 'shortlisted')).toBe(true));
    });
});
