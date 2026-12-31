import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import UsersTab from './UsersTab';
import { mockFetch } from '../../test/fetchMock';
import { renderApp } from '../../test/render';

const user = {
    id: 3,
    fullName: 'Lan',
    email: 'lan@x.test',
    role: 'user',
    status: 'active',
    company: null,
    position: null,
    createdAt: null,
    taxCode: null,
    website: null,
    verified: false,
    emailDomainMatch: false,
    version: 'v1',
};

it('reloads the list when the record changed since it was read (FEAT-27)', async () => {
    const calls = mockFetch({
        'GET /api/v1/admin/users': { body: { items: [user], page: 1, pageSize: 15, total: 1 } },
        'PATCH /api/v1/admin/users/3': { status: 409, body: { code: 'admin.stale', detail: 'Bản ghi đã được thay đổi.' } },
    });
    renderApp(<UsersTab onChanged={() => undefined} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Sửa' }));
    await userEvent.type(screen.getByLabelText(/Họ/), ' B');
    await userEvent.click(screen.getByRole('button', { name: /Lưu/ }));

    await waitFor(() => expect(calls.filter((call) => call.method === 'GET')).toHaveLength(2));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
