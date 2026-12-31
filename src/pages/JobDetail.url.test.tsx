import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';
import JobDetail from './JobDetail';
import { mockFetch } from '../test/fetchMock';
import { jobDto } from '../test/dto';

const Address = () => {
    const { pathname, search } = useLocation();
    return <output data-testid="address">{pathname + search}</output>;
};

const open = (entry: string) => {
    mockFetch({ 'GET /api/v1/jobs/7': { body: { job: jobDto({ id: 7, title: 'Lập trình viên', company: 'Công ty A' }), relatedJobs: [] } } });
    render(
        <MemoryRouter initialEntries={[entry]}>
            <AppProviders>
                <Routes>
                    <Route path="/jobs" element={<p>Danh sách</p>} />
                    <Route path="/jobs/:id" element={<JobDetail />} />
                    <Route path="/viec-lam/:slug" element={<JobDetail />} />
                </Routes>
                <Address />
            </AppProviders>
        </MemoryRouter>,
    );
};

describe('JobDetail address (NEW-114d)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it.each(['/jobs/7', '/viec-lam/ten-cu-7', '/viec-lam/lap-trinh-vien-7'])('%s ends on the canonical address', async (entry) => {
        open(entry);
        await screen.findByRole('heading', { name: 'Lập trình viên' });
        await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('/viec-lam/lap-trinh-vien-7'));
        expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${window.location.origin}/viec-lam/lap-trinh-vien-7`);
    });

    it('keeps the query string, and "back" after a redirected first visit goes to the job list', async () => {
        open('/jobs/7?utm=zalo');
        await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('/viec-lam/lap-trinh-vien-7?utm=zalo'));
        await userEvent.click(screen.getByRole('button', { name: 'Quay lại kết quả' }));
        expect(await screen.findByText('Danh sách')).toBeInTheDocument();
    });
});
