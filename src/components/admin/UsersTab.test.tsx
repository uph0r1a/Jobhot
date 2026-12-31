import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UsersTab from './UsersTab';
import { mockFetch, problem } from '../../test/fetchMock';
import { renderApp } from '../../test/render';
import type { AdminUserRow } from '../../types/rest';

const user: AdminUserRow = {
    id: 3,
    fullName: 'Trần Thị Bình',
    email: 'binh@example.com',
    role: 'user',
    status: 'active',
    company: null,
    position: null,
    taxCode: null,
    website: null,
    verified: false,
    emailDomainMatch: false,
    version: 'v1',
    createdAt: '2026-11-30T08:00:00',
};
const list = (items: AdminUserRow[]) => ({ body: { items, page: 1, pageSize: 15, total: items.length } });

describe('admin UsersTab', () => {
    it('lists users and sends the search and filters to the server', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/users': list([user]) });
        renderApp(<UsersTab onChanged={() => undefined} />);

        expect(await screen.findByText('Trần Thị Bình')).toBeInTheDocument();

        await userEvent.selectOptions(screen.getByLabelText('Lọc theo vai trò'), 'employer');
        await waitFor(() => expect(calls.some((call) => call.query.get('role') === 'employer')).toBe(true));

        await userEvent.type(screen.getByLabelText('Tìm theo tên hoặc email'), 'binh');
        await waitFor(() => expect(calls.some((call) => call.query.get('search') === 'binh')).toBe(true));
    });

    it('locks an account with a PATCH that carries only the status', async () => {
        const onChanged = vi.fn();
        const calls = mockFetch({ 'GET /api/v1/admin/users': list([user]), 'PATCH /api/v1/admin/users/3': { status: 204 } });
        renderApp(<UsersTab onChanged={onChanged} />);

        await userEvent.click(await screen.findByRole('button', { name: /Khóa/ }));

        await waitFor(() => expect(onChanged).toHaveBeenCalled());
        expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ status: 'suspended', version: 'v1' });
    });

    it('sends only the fields that changed when editing', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/users': list([user]), 'PATCH /api/v1/admin/users/3': { status: 204 } });
        renderApp(<UsersTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Sửa' }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.selectOptions(within(dialog).getByLabelText('Vai trò'), 'employer');
        await userEvent.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));

        await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true));
        expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ role: 'employer', version: 'v1' });
    });

    it('makes no request when nothing was changed', async () => {
        const calls = mockFetch({ 'GET /api/v1/admin/users': list([user]) });
        renderApp(<UsersTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Sửa' }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Lưu thay đổi' }));

        expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(0);
    });

    it('shows the server reason inside the dialog when the e-mail is taken', async () => {
        mockFetch({ 'GET /api/v1/admin/users': list([user]), 'PATCH /api/v1/admin/users/3': problem(409, 'Email này đã được sử dụng bởi tài khoản khác.', 'profile.email_taken') });
        renderApp(<UsersTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Sửa' }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.clear(within(dialog).getByLabelText('Email'));
        await userEvent.type(within(dialog).getByLabelText('Email'), 'other@example.com');
        await userEvent.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));

        expect(await within(dialog).findByText('Email này đã được sử dụng bởi tài khoản khác.')).toBeInTheDocument();
    });

    it('warns that an employer’s postings will be closed before deleting', async () => {
        mockFetch({ 'GET /api/v1/admin/users': list([{ ...user, role: 'employer' }]), 'DELETE /api/v1/admin/users/3': { status: 204 } });
        renderApp(<UsersTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Xóa' }));

        expect(await screen.findByText(/sẽ bị đóng/)).toBeInTheDocument();
    });

    it('explains why an administrator cannot be deleted', async () => {
        mockFetch({ 'GET /api/v1/admin/users': list([user]), 'DELETE /api/v1/admin/users/3': problem(403, 'Không thể chỉnh sửa hoặc xóa tài khoản quản trị.', 'admin.protected_account') });
        renderApp(<UsersTab onChanged={() => undefined} />);

        await userEvent.click(await screen.findByRole('button', { name: 'Xóa' }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Xóa tài khoản' }));

        expect(await screen.findByText('Không thể chỉnh sửa hoặc xóa tài khoản quản trị.')).toBeInTheDocument();
    });
});
