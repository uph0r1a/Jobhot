import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CandidatesTab from './CandidatesTab';
import { splitSkills } from './CandidateDialog';
import { mockFetch, problem } from '../../test/fetchMock';
import { renderApp } from '../../test/render';
import type { Applicant } from '../../types/rest';

const applicant: Applicant = {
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
