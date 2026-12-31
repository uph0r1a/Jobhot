import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';
import { mockFetch } from '../test/fetchMock';
import { jobDto } from '../test/dto';
import Jobs from './Jobs';

const Query = () => <output data-testid="query">{useLocation().search}</output>;
const utc = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 19);
const ITEMS = [
    jobDto({ id: 1, title: 'Cũ lương cao', company: 'A', salaryMin: 30_000_000, salaryMax: 40_000_000, createdAt: utc(20) }),
    jobDto({ id: 2, title: 'Mới lương vừa', company: 'B', salaryMin: 12_000_000, salaryMax: 18_000_000, createdAt: utc(2) }),
];
const titles = () =>
    within(screen.getByRole('region', { name: 'Kết quả tìm kiếm' }))
        .queryAllByRole('heading', { level: 2 })
        .map((h) => h.textContent);

afterEach(() => localStorage.clear());

describe('job search salary and date filters (NEW-75)', () => {
    it('narrows the list, keeps both in the URL, shows chips and clears them', async () => {
        mockFetch({ 'GET /api/v1/jobs': { body: { items: ITEMS, page: 1, pageSize: 100, total: 2 } } });
        render(
            <MemoryRouter initialEntries={['/jobs']}>
                <AppProviders>
                    <Jobs />
                    <Query />
                </AppProviders>
            </MemoryRouter>,
        );
        await screen.findByRole('link', { name: 'Cũ lương cao' });
        const filters = within(screen.getByRole('complementary', { name: 'Bộ lọc' }));

        await userEvent.selectOptions(filters.getByLabelText('Mức lương'), '30-50');
        expect(titles()).toEqual(['Cũ lương cao']);
        await userEvent.selectOptions(filters.getByLabelText('Đăng trong'), '7');
        expect(titles()).toEqual(['Không tìm thấy việc phù hợp']);
        expect(screen.getByTestId('query').textContent).toContain('salary=30-50');
        expect(screen.getByTestId('query').textContent).toContain('posted=7');
        expect(screen.getByText('0 kết quả')).toHaveAttribute('aria-live', 'polite');

        await userEvent.click(screen.getByRole('button', { name: 'Bỏ lọc 30–50 triệu' }));
        expect(titles()).toEqual(['Mới lương vừa']);
        await userEvent.click(screen.getByRole('button', { name: 'Xóa tất cả' }));
        expect(titles()).toHaveLength(2);
    });
});
