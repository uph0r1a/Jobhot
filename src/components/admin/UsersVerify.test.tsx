import { expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UsersTab from './UsersTab';
import { mockFetch } from '../../test/fetchMock';
import { renderApp } from '../../test/render';

const employer = {
    id: 3,
    fullName: 'Chị HR',
    email: 'hr@acme.vn',
    role: 'employer',
    status: 'active',
    company: 'ACME',
    position: null,
    createdAt: null,
    taxCode: '0312345678',
    website: 'https://acme.vn',
    verified: false,
    emailDomainMatch: true,
    version: 'v1',
};

it('shows the evidence and verifies an employer (NEW-126)', async () => {
    const calls = mockFetch({
        'GET /api/v1/admin/users': { body: { items: [employer], page: 1, pageSize: 20, total: 1 } },
        'PUT /api/v1/admin/users/3/verification': { status: 204 },
    });
    renderApp(<UsersTab onChanged={() => undefined} />);

    expect(await screen.findByText(/0312345678.*email khớp tên miền/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Xác minh' }));

    await waitFor(() => expect(JSON.stringify(calls)).toContain('verification'));
});
