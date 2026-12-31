import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CompareDialog from './CompareDialog';
import { mockFetch, problem } from '../../test/fetchMock';

const pick = (id: number) => ({ id, title: `Việc ${id}`, company: 'Công ty' });

describe('CompareDialog (NEW-161)', () => {
    // An unsave that was still in flight can take a job out of the picks while the dialog is open.
    it('keeps each posting under its own job when a pick is taken out', async () => {
        mockFetch({ 'GET /api/v1/jobs/1': problem(404, 'Không tìm thấy.', 'job.not_found'), 'GET /api/v1/jobs/2': problem(500, 'Lỗi.', 'server.error') });
        const view = (ids: number[]) => (
            <MemoryRouter>
                <CompareDialog picks={ids.map(pick)} onClose={() => undefined} />
            </MemoryRouter>
        );
        const { rerender } = render(view([1, 2]));
        await screen.findByText('Tin không còn công khai');

        rerender(view([2]));
        const column = within(screen.getByRole('table')).getByRole('columnheader', { name: /Việc 2/ });
        expect(column).toHaveTextContent('Không tải được tin này');
        expect(screen.queryByText('Tin không còn công khai')).not.toBeInTheDocument();
    });
});
