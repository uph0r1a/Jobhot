import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ApplicationProgress from './ApplicationProgress';

const rest = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api', () => ({ rest }));

const application = { id: 5, job_id: 2, status: 'reviewing' as const, title: 'Dev', company: 'ACME', history: [{ status: 'reviewing' as const, at: '2026-12-27T03:00:00Z' }] };

beforeEach(() => rest.mockReset());

describe('ApplicationProgress (FEAT-03)', () => {
    it('shows the history and withdraws only after confirming', async () => {
        rest.mockResolvedValue({ ok: true });
        const onWithdrawn = vi.fn();
        render(<ApplicationProgress application={application} onWithdrawn={onWithdrawn} />);
        expect(screen.getByRole('list', { name: 'Diễn biến đơn Dev' })).toHaveTextContent('27/12/2026');

        await userEvent.click(screen.getByRole('button', { name: 'Rút đơn' }));
        expect(rest).not.toHaveBeenCalled();
        await userEvent.click(screen.getByRole('button', { name: 'Xác nhận rút đơn' }));

        expect(rest).toHaveBeenCalledWith('/me/applications/5', { method: 'DELETE' });
        await waitFor(() => expect(onWithdrawn).toHaveBeenCalled());
    });

    it.each(['hired', 'rejected', 'withdrawn'] as const)('offers no withdrawal when %s', (status) => {
        render(<ApplicationProgress application={{ ...application, status }} onWithdrawn={vi.fn()} />);
        expect(screen.queryByRole('button', { name: 'Rút đơn' })).toBeNull();
    });
});
