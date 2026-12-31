import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';
import Jobs from './Jobs';
import { mockFetch } from '../test/fetchMock';
import { jobDto } from '../test/dto';

const items = [
    jobDto({ id: 1, title: 'Kế toán trưởng', company: 'Ánh Dương', location: 'Đà Nẵng', experience: '3-5 năm', workMode: 'remote' }),
    jobDto({ id: 2, title: 'Lập trình viên', company: 'Bình Minh', location: 'Hà Nội', experience: '1-2 năm', workMode: 'onsite' }),
];

const open = (entry: string) => {
    mockFetch({ 'GET /api/v1/jobs': { body: { items, page: 1, pageSize: 100, total: 2 } } });
    render(
        <MemoryRouter initialEntries={[entry]}>
            <AppProviders>
                <Jobs />
            </AppProviders>
        </MemoryRouter>,
    );
};
const results = () => within(screen.getByRole('region', { name: 'Kết quả tìm kiếm' }));

describe('structured search (FEAT-08)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it.each(['/jobs?keyword=ke+toan&location=da+nang', '/jobs?mode[]=remote', '/jobs?experience[]=3-5+n%C4%83m', '/jobs?company[]=%C3%81nh+D%C6%B0%C6%A1ng'])(
        '%s finds only the matching job',
        async (entry) => {
            open(entry);
            expect(await results().findByRole('heading', { name: 'Kế toán trưởng' })).toBeInTheDocument();
            expect(results().queryByRole('heading', { name: 'Lập trình viên' })).toBeNull();
        },
    );

    it('suggests while typing without marks, and searches on picking', async () => {
        open('/jobs');
        await results().findByRole('heading', { name: 'Lập trình viên' });
        const boxes = await screen.findAllByRole('combobox', { name: 'Từ khoá' });
        await userEvent.type(boxes[0] as HTMLElement, 'lap tr');
        await userEvent.click(await screen.findByRole('option', { name: 'Lập trình viên' }));
        await waitFor(() => expect(results().queryByRole('heading', { name: 'Kế toán trưởng' })).toBeNull());
    });
});
