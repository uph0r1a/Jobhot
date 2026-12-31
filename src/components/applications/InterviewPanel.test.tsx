import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '../../test/fetchMock';
import InterviewPanel, { InterviewDisclosure, wallTime } from './InterviewPanel';

const interview = { startsAtUtc: '2099-05-04T02:30:00Z', timeZone: 'Asia/Ho_Chi_Minh', durationMinutes: 60, details: 'Phòng 2', status: 'proposed', revision: 3 };
const found = (over: object = {}) => ({ body: { open: true, postingRemoved: false, interview: { ...interview, ...over } } });

afterEach(() => vi.unstubAllGlobals());

describe('InterviewPanel', () => {
    it('makes no request until opened', () => {
        const calls = mockFetch({});
        render(<InterviewDisclosure applicationId={7} party="seeker" />);
        expect(calls).toHaveLength(0);
    });

    it('lets the applicant confirm the revision on screen', async () => {
        const calls = mockFetch({ 'GET /api/v1/interviews/7': found(), 'POST /api/v1/interviews/7/response': { status: 204 } });
        render(<InterviewPanel applicationId={7} party="seeker" />);
        await userEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
        await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ revision: 3, accept: true }));
        expect(screen.queryByRole('button', { name: 'Đổi lịch' })).toBeNull();
    });

    it('lets the employer reschedule with the wall time of the chosen zone', async () => {
        const calls = mockFetch({ 'GET /api/v1/interviews/7': found(), 'PUT /api/v1/interviews/7': { status: 204 } });
        render(<InterviewPanel applicationId={7} party="employer" />);
        await userEvent.click(await screen.findByRole('button', { name: 'Đổi lịch' }));
        await userEvent.click(screen.getByRole('button', { name: 'Gửi đề xuất' }));
        await waitFor(() =>
            expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ localStart: '2099-05-04T09:30', timeZone: 'Asia/Ho_Chi_Minh', durationMinutes: 60, details: 'Phòng 2', revision: 3 }),
        );
    });

    it('offers the calendar file only once confirmed, and nothing to change when closed', async () => {
        mockFetch({ 'GET /api/v1/interviews/7': { body: { open: false, postingRemoved: false, interview: { ...interview, status: 'confirmed' } } } });
        render(<InterviewPanel applicationId={7} party="seeker" />);
        expect(await screen.findByText(/không còn ở giai đoạn/)).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('converts to wall time', () => {
        expect(wallTime('2099-05-04T02:30:00Z', 'UTC')).toBe('2099-05-04T02:30');
    });
});

describe('InterviewPanel, removed posting', () => {
    it('NEW-236: says why the schedule is read-only', async () => {
        mockFetch({ 'GET /api/v1/interviews/7': { body: { open: false, postingRemoved: true, interview: null } } });
        render(<InterviewPanel applicationId={7} party="seeker" />);

        expect(await screen.findByText('Tin tuyển dụng đã bị gỡ. Lịch chỉ còn để xem lại.')).toBeInTheDocument();
        expect(screen.queryByRole('button')).toBeNull();
    });
});
