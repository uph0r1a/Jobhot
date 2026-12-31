import { describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Editor } from '@tiptap/react';
import JobFormDialog, { validateJobForm } from './JobFormDialog';
import { mockFetch, problem } from '../../test/fetchMock';
import { renderApp } from '../../test/render';
import type { EmployerJobDetail } from '../../types/rest';

const valid = {
    title: 'Dev',
    salary: '',
    location: 'Hà Nội',
    categoryId: '',
    workType: 'Full-time',
    level: 'Nhân viên',
    quantity: '',
    experience: '',
    workMode: '',
    deadline: '2026-12-31',
    description: 'Mô tả',
    requirements: '',
    responsibilities: '',
    benefits: '',
};

describe('validateJobForm', () => {
    // NEW-57: the API's length limits, shown beside the field before anything is sent.
    it.each([
        ['title', 200],
        ['salary', 100],
        ['description', 20_000],
        ['requirements', 20_000],
        ['responsibilities', 20_000],
        ['benefits', 20_000],
    ] as const)('allows %s up to %i characters and no more', (field, max) => {
        expect(validateJobForm({ ...valid, [field]: 'x'.repeat(max) }, '2026-12-03')).toEqual({});
        expect(validateJobForm({ ...valid, [field]: 'x'.repeat(max + 1) }, '2026-12-03')).toEqual({ [field]: `Tối đa ${max} ký tự.` });
    });

    it('accepts today as the closing date and refuses yesterday', () => {
        expect(validateJobForm({ ...valid, deadline: '2026-12-03' }, '2026-12-03')).toEqual({});
        expect(validateJobForm({ ...valid, deadline: '2026-12-02' }, '2026-12-03')).toHaveProperty('deadline');
    });

    it('accepts a complete form', () => {
        expect(validateJobForm(valid, '2026-12-03')).toEqual({});
    });

    it('requires title, description and a deadline that is not in the past', () => {
        const errors = validateJobForm({ ...valid, title: '  ', description: '', deadline: '2026-12-02' }, '2026-12-03');
        expect(Object.keys(errors).sort()).toEqual(['deadline', 'description', 'title']);
        expect(validateJobForm({ ...valid, deadline: '' }, '2026-12-03').deadline).toMatch(/chọn/);
    });

    it('accepts a deadline of today and bounds the quantity', () => {
        expect(validateJobForm({ ...valid, deadline: '2026-12-03' }, '2026-12-03').deadline).toBeUndefined();
        expect(validateJobForm({ ...valid, quantity: '0' }, '2026-12-03').quantity).toBeDefined();
        expect(validateJobForm({ ...valid, quantity: '10001' }, '2026-12-03').quantity).toBeDefined();
        expect(validateJobForm({ ...valid, quantity: '2.5' }, '2026-12-03').quantity).toBeDefined();
        expect(validateJobForm({ ...valid, quantity: '5' }, '2026-12-03').quantity).toBeUndefined();
    });
});

const existing: EmployerJobDetail = {
    id: 7,
    title: 'Backend Dev',
    company: 'Acme',
    location: 'Đà Nẵng',
    workType: 'Full-time',
    level: 'Senior',
    salary: '30 triệu',
    description: 'Viết API',
    requirements: 'C#',
    benefits: 'Bảo hiểm',
    responsibilities: 'Thiết kế',
    quantity: 3,
    gender: 'Nam',
    experience: '3-5 năm',
    categoryId: 2,
    deadline: '2099-01-01',
    status: 'active',
    logo: null,
    companyInfo: { website: null, size: null, field: null, address: null, description: null },
    categoryName: null,
    categoryIcon: null,
    applicants: null,
    createdAt: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: '',
    salaryNegotiable: false,
    workMode: null,
    companyVerified: false,
    requiresCv: false,
    isOpen: true,
    daysLeft: null,
};

describe('JobFormDialog', () => {
    it('shows what an existing posting really holds, not the first option (FEAT-30)', () => {
        renderApp(<JobFormDialog job={{ ...existing, location: '', categoryName: 'Kế toán' }} categories={[]} onClose={() => undefined} onSaved={() => undefined} />);

        expect(screen.getByLabelText(/Địa điểm/)).toHaveDisplayValue('Chưa ghi, hãy chọn');
        expect(screen.getByLabelText(/Danh mục/)).toHaveDisplayValue('Kế toán');
    });

    it('does not call the API while required fields are missing', async () => {
        const calls = mockFetch({});
        renderApp(<JobFormDialog job={null} categories={[]} onClose={() => undefined} onSaved={() => undefined} />);

        await userEvent.click(screen.getByRole('button', { name: 'Đăng tuyển dụng' }));

        expect(await screen.findByText('Vui lòng nhập tiêu đề.')).toBeInTheDocument();
        expect(calls).toHaveLength(0);
    });

    it('creates a job with POST', async () => {
        const calls = mockFetch({ 'POST /api/v1/employer/jobs': { status: 201, body: { id: 9 } } });
        const onSaved = vi.fn();
        renderApp(<JobFormDialog job={null} categories={[{ id: 4, name: 'CNTT', icon: null, jobCount: 0 }]} onClose={() => undefined} onSaved={onSaved} />);

        await userEvent.type(screen.getByLabelText(/Tiêu đề công việc/), '  Lập trình viên  ');
        const description = (await screen.findByRole('textbox', { name: /Mô tả công việc/ })) as HTMLElement & { editor: Editor };
        act(() => void description.editor.commands.insertContent('Viết code'));
        await userEvent.type(screen.getByLabelText(/Hạn nộp hồ sơ/), '2099-05-06');
        await userEvent.selectOptions(screen.getByLabelText(/Danh mục/), '4');
        await userEvent.click(screen.getByRole('button', { name: 'Đăng tuyển dụng' }));

        await waitFor(() => expect(onSaved).toHaveBeenCalledWith(true, undefined));
        expect(calls[0]?.body).toMatchObject({ title: 'Lập trình viên', description: 'Viết code', deadline: '2099-05-06', categoryId: 4, workType: 'Full-time', requirements: null, salary: null });
    });

    it('edits with PUT and sends back every field, including the ones the form does not show', async () => {
        const calls = mockFetch({ 'PUT /api/v1/employer/jobs/7': { body: { id: 7 } } });
        const onSaved = vi.fn();
        renderApp(<JobFormDialog job={existing} categories={[]} onClose={() => undefined} onSaved={onSaved} />);

        await userEvent.clear(screen.getByLabelText(/Tiêu đề công việc/));
        await userEvent.type(screen.getByLabelText(/Tiêu đề công việc/), 'Senior Backend');
        await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

        await waitFor(() => expect(onSaved).toHaveBeenCalledWith(false, undefined));
        expect(calls[0]?.body).toMatchObject({
            title: 'Senior Backend',
            gender: 'Nam',
            quantity: 3,
            experience: '3-5 năm',
            benefits: 'Bảo hiểm',
            responsibilities: 'Thiết kế',
            requirements: 'C#',
            level: 'Senior',
        });
    });

    it('shows the API reason when the server refuses', async () => {
        mockFetch({ 'PUT /api/v1/employer/jobs/7': problem(400, 'Hạn nộp hồ sơ không được ở trong quá khứ.', 'job.deadline_in_past') });
        const onSaved = vi.fn();
        renderApp(<JobFormDialog job={existing} categories={[]} onClose={() => undefined} onSaved={onSaved} />);

        await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

        expect(await screen.findByText('Hạn nộp hồ sơ không được ở trong quá khứ.')).toBeInTheDocument();
        expect(onSaved).not.toHaveBeenCalled();
    });
});

describe('JobFormDialog copying an earlier posting (NEW-173)', () => {
    const old: EmployerJobDetail = { ...existing, status: 'rejected', deadline: '2020-01-01', applicants: 12, createdAt: '2020-01-01T00:00:00', workMode: 'remote' };
    const open = (onSaved = vi.fn()) => renderApp(<JobFormDialog job={null} copyOf={old} categories={[]} onClose={() => undefined} onSaved={onSaved} />);

    it('pre-fills the fields but not the deadline, and saves nothing by itself', async () => {
        const calls = mockFetch({});
        open();

        expect(screen.getByLabelText(/Tiêu đề công việc/)).toHaveValue('Backend Dev');
        expect(screen.getByLabelText(/Hạn nộp hồ sơ/)).toHaveValue('');
        await userEvent.click(screen.getByRole('button', { name: 'Đăng tuyển dụng' }));

        expect(await screen.findByText(/Vui lòng chọn hạn nộp/)).toBeInTheDocument();
        expect(calls).toHaveLength(0);
    });

    it('submits a new posting with the copied fields and no status or history', async () => {
        const calls = mockFetch({ 'POST /api/v1/employer/jobs': { status: 201, body: { id: 8 } } });
        const onSaved = vi.fn();
        open(onSaved);

        await userEvent.type(screen.getByLabelText(/Hạn nộp hồ sơ/), '2099-05-06');
        await userEvent.click(screen.getByRole('button', { name: 'Đăng tuyển dụng' }));

        await waitFor(() => expect(onSaved).toHaveBeenCalledWith(true, undefined));
        expect(calls).toHaveLength(1);
        expect(calls[0]?.method).toBe('POST');
        expect(calls[0]?.body).toEqual({
            title: 'Backend Dev',
            description: 'Viết API',
            requirements: 'C#',
            benefits: 'Bảo hiểm',
            responsibilities: 'Thiết kế',
            salary: '30 triệu',
            location: 'Đà Nẵng',
            workType: 'Full-time',
            level: 'Senior',
            categoryId: 2,
            quantity: 3,
            gender: 'Nam',
            experience: '3-5 năm',
            workMode: 'remote',
            deadline: '2099-05-06',
            requiresCv: false,
        });
    });
});
