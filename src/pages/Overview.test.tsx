import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSession, clearSession } from '../lib/auth';
import { profileDto, savedJobDto } from '../test/dto';
import { mockFetch, paged, problem } from '../test/fetchMock';
import Overview from './Overview';

const application = (id: number, status: string, appliedAt: string) => ({
    closed: false,
    id,
    jobId: id + 100,
    status,
    appliedAt,
    history: [],
    unread: false,
    canMessage: true,
    title: `Vị trí ${id}`,
    company: 'Công ty A',
    location: 'Hà Nội',
    salary: null,
    logo: null,
});

const routes = (over: Record<string, { status?: number; body?: unknown }> = {}) => ({
    'GET /api/v1/me/profile': { body: profileDto({ fullName: 'An', email: 'an@example.com', position: 'Kế toán', cvName: 'cv-an.pdf' }) },
    'GET /api/v1/me/applications': paged([application(1, 'new', '2026-12-01T00:00:00'), application(2, 'interview', '2026-12-20T00:00:00')]),
    'GET /api/v1/me/saved-jobs': paged([savedJobDto({ jobId: 7, title: 'Sắp hết hạn', deadline: '2026-12-25' }), savedJobDto({ jobId: 8, title: 'Còn lâu', deadline: '2027-03-01' })]),
    'GET /api/v1/messages': paged([{ id: 1, jobId: 101, title: 'Vị trí 1', name: 'HR', company: 'Công ty A', preview: null, lastAt: null, unread: 3, readOnly: false }]),
    ...over,
});

const show = () =>
    render(
        <MemoryRouter>
            <Overview />
        </MemoryRouter>,
    );
const region = (name: string) => screen.findByRole('region', { name });

describe('seeker overview (UI-11)', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T05:00:00Z') });
        saveSession({ role: 'user', name: 'An', email: 'an@example.com', rememberMe: true });
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        clearSession();
        localStorage.clear();
    });

    it('lists applications newest first, each with its status in words', async () => {
        mockFetch(routes());
        show();

        const card = await region('Đơn ứng tuyển');
        const rows = await within(card).findAllByRole('listitem');

        expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining('Vị trí 2'), expect.stringContaining('Vị trí 1')]);
        expect(rows[0]).toHaveTextContent('Phỏng vấn');
        expect(rows[1]).toHaveTextContent('Đang chờ');
    });

    it('reports profile completeness with what is missing, counting the uploaded CV', async () => {
        mockFetch(routes());
        show();

        const card = await region('Hồ sơ');

        expect(await within(card).findByRole('progressbar')).toHaveAttribute('value', '50');
        expect(card).toHaveTextContent('Số điện thoại');
        expect(await region('CV của bạn')).toHaveTextContent('cv-an.pdf');
    });

    it('alerts on a saved job closing soon, unread messages and an interview, and not on a distant deadline', async () => {
        mockFetch(routes());
        show();

        const card = await region('Cần chú ý');

        expect(await within(card).findByRole('link', { name: /Sắp hết hạn/ })).toHaveTextContent('còn 2 ngày');
        expect(await within(card).findByRole('link', { name: /3 tin nhắn chưa đọc/ })).toHaveAttribute('href', '/messages');
        expect(await within(card).findByRole('link', { name: /Vị trí 2/ })).toHaveTextContent('Phỏng vấn');
        expect(card).not.toHaveTextContent('Còn lâu');
    });

    it('keeps the other panels when one request fails, and does not claim there is nothing to do', async () => {
        mockFetch(routes({ 'GET /api/v1/me/saved-jobs': problem(500, 'Máy chủ lỗi', 'server.error') }));
        show();

        expect(await within(await region('Việc làm đã lưu')).findByRole('alert')).toBeInTheDocument();
        expect(await within(await region('Đơn ứng tuyển')).findAllByRole('listitem')).toHaveLength(2);
        expect(await region('Cần chú ý')).toHaveTextContent('Chưa kiểm tra được đầy đủ');
    });
});
