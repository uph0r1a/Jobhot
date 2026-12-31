import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '../test/fetchMock';
import JobDetail from './JobDetail';

afterEach(() => {
    vi.useRealTimers();
});

describe('NEW-122: a job that fails to load', () => {
    it('stays on the page with a retry, however long the reader waits', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        mockFetch({ 'GET /api/v1/jobs/1': { status: 500, body: {} } });
        render(
            <MemoryRouter initialEntries={['/jobs/1']}>
                <Routes>
                    <Route path="/jobs/:id" element={<JobDetail />} />
                    <Route path="/" element={<p>trang chủ</p>} />
                </Routes>
            </MemoryRouter>,
        );
        expect(await screen.findByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
        await act(() => vi.advanceTimersByTimeAsync(60_000));
        expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
        expect(screen.queryByText('trang chủ')).toBeNull();
    });
});
