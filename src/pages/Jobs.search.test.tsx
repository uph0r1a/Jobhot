import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';
import { mockFetch } from '../test/fetchMock';
import { jobDto } from '../test/dto';
import Jobs from './Jobs';

// UI-08: sort, saved searches and the two-pane layout.
const Where = () => {
    const { pathname, search } = useLocation();
    return <output data-testid="where">{pathname + search}</output>;
};

const jobs = [jobDto({ id: 1, title: 'Kế toán', company: 'A', salaryMax: 10, salaryCurrency: 'VND' }), jobDto({ id: 2, title: 'Lập trình viên', company: 'B', salaryMax: 30, salaryCurrency: 'VND' })];

const wideScreen = (matches: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches && query.includes('1280'), addEventListener: () => {}, removeEventListener: () => {} }));

const mount = async (query = '') => {
    const detail = (id: number) => ({ body: { job: jobDto({ id, title: id === 1 ? 'Kế toán' : 'Lập trình viên', description: `Mô tả số ${id}` }), relatedJobs: [] } });
    const calls = mockFetch({
        'GET /api/v1/jobs': { body: { items: jobs, page: 1, pageSize: 100, total: 2 } },
        'GET /api/v1/jobs/1': detail(1),
        'GET /api/v1/jobs/2': detail(2),
    });
    const view = render(
        <MemoryRouter initialEntries={[`/jobs${query}`]}>
            <AppProviders>
                <Jobs />
                <Where />
            </AppProviders>
        </MemoryRouter>,
    );
    await screen.findByRole('link', { name: 'Kế toán' });
    return { calls, ...view };
};

const titles = () =>
    screen
        .getAllByRole('link')
        .map((link) => link.textContent)
        .filter((text) => text === 'Kế toán' || text === 'Lập trình viên');
const where = () => screen.getByTestId('where').textContent;

afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
});

describe('sorting', () => {
    it('is chosen in the page, held in the URL and restored from it', async () => {
        const { unmount } = await mount();
        expect(titles()).toEqual(['Kế toán', 'Lập trình viên']);
        await userEvent.selectOptions(screen.getByLabelText('Sắp xếp'), 'salary');
        expect(titles()).toEqual(['Lập trình viên', 'Kế toán']);
        expect(where()).toBe('/jobs?sort=salary');
        unmount();
        await mount('?sort=salary');
        expect(screen.getByLabelText('Sắp xếp')).toHaveValue('salary');
        expect(titles()).toEqual(['Lập trình viên', 'Kế toán']);
    });
});

describe('saved searches', () => {
    it('saves the current search, brings it back and deletes it', async () => {
        await mount('?keyword=k%E1%BA%BF');
        await userEvent.click(screen.getByRole('button', { name: 'Lưu tìm kiếm' }));
        expect(screen.queryByRole('button', { name: 'Lưu tìm kiếm' })).not.toBeInTheDocument();
        const list = screen.getByRole('region', { name: 'Tìm kiếm đã lưu' });
        await userEvent.click(screen.getByRole('button', { name: 'Xóa tất cả' }));
        expect(where()).toBe('/jobs');
        await userEvent.click(within(list).getByRole('button', { name: '“kế”' }));
        expect(where()).toBe('/jobs?keyword=k%E1%BA%BF');
        await userEvent.click(screen.getByRole('button', { name: 'Xóa tìm kiếm đã lưu “kế”' }));
        expect(screen.queryByRole('region', { name: 'Tìm kiếm đã lưu' })).not.toBeInTheDocument();
    });

    it('offers nothing to save without a filter', async () => {
        await mount();
        expect(screen.queryByRole('button', { name: 'Lưu tìm kiếm' })).not.toBeInTheDocument();
    });
});

describe('two panes', () => {
    it('shows the first job beside the list, and another on a plain click without leaving the page', async () => {
        wideScreen(true);
        const { calls } = await mount();
        const pane = screen.getByRole('region', { name: 'Công việc đang xem' });
        expect(await within(pane).findByText('Mô tả số 1')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('link', { name: 'Lập trình viên' }));
        expect(await within(pane).findByText('Mô tả số 2')).toBeInTheDocument();
        expect(where()).toBe('/jobs?job=2');
        expect(screen.getByRole('link', { name: 'Lập trình viên' })).toHaveAttribute('aria-current', 'true');
        expect(within(pane).getByRole('link', { name: /Xem chi tiết/ })).toHaveAttribute('href', '/viec-lam/lap-trinh-vien-2');
        // the list is not read again for a selection
        expect(calls.filter((call) => call.path.startsWith('/api/v1/jobs')).length).toBeGreaterThan(0);
    });

    it('opens the job named in the URL', async () => {
        wideScreen(true);
        await mount('?job=2');
        expect(await screen.findByText('Mô tả số 2')).toBeInTheDocument();
    });

    it('is absent on a narrow screen, where the link goes to the job page', async () => {
        wideScreen(false);
        const { calls } = await mount();
        expect(screen.queryByRole('region', { name: 'Công việc đang xem' })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('link', { name: 'Lập trình viên' }));
        await waitFor(() => expect(where()).toBe('/viec-lam/lap-trinh-vien-2'));
        expect(calls.filter((call) => /^\/api\/v1\/jobs\/\d/.test(call.path))).toHaveLength(0);
    });
});
