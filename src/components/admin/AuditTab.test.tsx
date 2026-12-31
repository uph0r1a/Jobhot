import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AuditTab from './AuditTab';
import { mockFetch } from '../../test/fetchMock';
import { renderApp } from '../../test/render';
import type { AuditEntry } from '../../types/rest';

const entry: AuditEntry = {
    id: 5,
    adminId: 1,
    adminName: 'Quản trị viên',
    adminEmail: 'admin@jobhot.vn',
    action: 'user.delete',
    targetType: 'user',
    targetId: 12,
    targetLabel: 'An <an@example.com>',
    details: null,
    createdAt: '2026-12-03T04:00:00Z',
};
const list = (items: AuditEntry[]) => ({ body: { items, page: 1, pageSize: 15, total: items.length } });

describe('admin AuditTab', () => {
    it('shows who did what to whom, using the snapshot of the target', async () => {
        mockFetch({ 'GET /api/v1/admin/audit-log': list([entry, { ...entry, id: 4, adminName: null, adminEmail: null, action: 'something.new', targetLabel: null, details: 'status=closed' }]) });
        renderApp(<AuditTab />);

        expect(await screen.findByText('Xóa người dùng')).toBeInTheDocument();
        expect(screen.getByRole('cell', { name: 'Quản trị viên' })).toBeInTheDocument();
        expect(screen.getByText('An <an@example.com>')).toBeInTheDocument();
        // An action this screen has no label for is shown as it is, and a missing admin falls back to the id.
        expect(screen.getByText('something.new')).toBeInTheDocument();
        expect(screen.getByText('#1')).toBeInTheDocument();
        expect(screen.getByText('status=closed')).toBeInTheDocument();
    });

    it('filters by action on the server and offers no way to change an entry', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/audit-log': list([entry]) });
        renderApp(<AuditTab />);
        await screen.findByText('Xóa người dùng');

        await userEvent.selectOptions(screen.getByLabelText('Lọc theo thao tác'), 'job.approve');

        await waitFor(() => expect(calls.some((call) => call.query.get('action') === 'job.approve')).toBe(true));
        expect(screen.queryByRole('button', { name: /Xóa|Sửa/ })).toBeNull();
    });

    it('names the command line for what was done there (NEW-128)', async () => {
        mockFetch({ 'GET /api/v1/admin/audit-log': list([{ ...entry, adminId: 0, adminName: null, adminEmail: null, action: 'admin.suspend' }]) });
        renderApp(<AuditTab />);

        expect(await screen.findByRole('cell', { name: 'Dòng lệnh' })).toBeInTheDocument();
        expect(screen.getAllByText('Khóa quản trị viên').length).toBeGreaterThan(0);
    });

    it('explains an empty log', async () => {
        mockFetch({ 'GET /api/v1/admin/audit-log': list([]) });
        renderApp(<AuditTab />);

        expect(await screen.findByText('Chưa có thao tác nào')).toBeInTheDocument();
    });
});
