import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import Employer from './Employer';
import { clearSession, saveSession } from '../lib/auth';
import { mockFetch, problem } from '../test/fetchMock';
import { renderApp } from '../test/render';

const company = {
    fullName: 'HR',
    email: 'hr@acme.vn',
    company: 'ACME',
    phone: null,
    address: null,
    industry: null,
    bio: null,
    website: null,
    companySize: null,
    taxCode: null,
    verified: false,
    logo: null,
};

afterEach(() => clearSession());

it('uploads a company logo (FEAT-09)', async () => {
    saveSession({ role: 'employer', name: 'HR', email: 'hr@acme.vn' });
    const calls = mockFetch({
        'GET /api/v1/employer/company': { body: company },
        'PUT /api/v1/employer/company/logo': { body: { ...company, logo: '/api/v1/logos/abc' } },
    });
    renderApp(<Employer />);

    await userEvent.click((await screen.findAllByRole('button', { name: /công ty/i }))[0]!);
    await userEvent.upload(await screen.findByLabelText('Tải logo lên'), new File(['x'], 'logo.png', { type: 'image/png' }));

    await waitFor(() => expect(calls.some((call) => call.method === 'PUT' && call.path === '/api/v1/employer/company/logo')).toBe(true));
    expect(await screen.findByRole('button', { name: 'Xóa logo' })).toBeInTheDocument();
});

it.each([401, 404, 500])('NEW-50: a %s answer shows the server’s reason and no form to save over the profile', async (status) => {
    saveSession({ role: 'employer', name: 'HR', email: 'hr@acme.vn' });
    let reachable = false;
    const calls = mockFetch({
        'GET /api/v1/employer/company': () => (reachable ? { body: company } : problem(status, 'Máy chủ chưa trả được hồ sơ.', 'x.y')),
    });
    renderApp(<Employer />);

    await userEvent.click((await screen.findAllByRole('button', { name: /công ty/i }))[0]!);
    expect(await screen.findByText('Máy chủ chưa trả được hồ sơ.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu thay đổi' })).toBeNull();
    expect(screen.queryByLabelText('Tên công ty')).toBeNull();

    reachable = true;
    await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByDisplayValue('ACME')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lưu thay đổi' })).toBeEnabled();
    expect(calls.some((call) => call.method === 'PUT')).toBe(false);
});
