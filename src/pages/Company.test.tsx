import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';
import Companies from './Companies';
import Company from './Company';
import { mockFetch } from '../test/fetchMock';
import { clearSession, saveSession } from '../lib/auth';

const row = (id: number, name: string) => ({ id, name, logo: null, openJobs: 2, locations: ['Hà Nội'] });
const profile = { id: 5, name: 'ACME', logo: null, industry: null, website: null, size: null, address: null, description: null, openJobs: 0 };
const none = { body: { items: [], page: 1, pageSize: 10, total: 0 } };

const open = (entry: string, routes: Parameters<typeof mockFetch>[0]) => {
    const calls = mockFetch(routes);
    render(
        <MemoryRouter initialEntries={[entry]}>
            <AppProviders>
                <Routes>
                    <Route path="/companies" element={<Companies />} />
                    <Route path="/companies/:id" element={<Company />} />
                </Routes>
            </AppProviders>
        </MemoryRouter>,
    );
    return calls;
};

describe('company directory and following (NEW-148, NEW-185)', () => {
    afterEach(() => {
        clearSession();
        vi.unstubAllGlobals();
    });

    it('keeps two companies with the same name apart, by id', async () => {
        open('/companies', { 'GET /api/v1/companies': { body: { items: [row(5, 'ACME'), row(9, 'ACME')], page: 1, pageSize: 20, total: 2 } } });
        const links = await screen.findAllByRole('link', { name: /ACME/ });
        expect(links.map((link) => link.getAttribute('href'))).toEqual(['/companies/5', '/companies/9']);
        expect(screen.queryByRole('button', { name: 'Đang theo dõi' })).toBeNull();
    });

    it('lets a job seeker follow', async () => {
        saveSession({ role: 'user', name: 'Lan', email: 'lan@x.test' });
        const calls = open('/companies/5', {
            'GET /api/v1/companies/5': { body: profile },
            'GET /api/v1/companies/5/jobs': none,
            'GET /api/v1/me/followed-companies': { body: [] },
            'PUT /api/v1/me/followed-companies/5': { status: 204 },
            'GET /api/v1/me/saved-jobs': none,
        });
        await userEvent.click(await screen.findByRole('button', { name: 'Theo dõi ACME' }));
        await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/v1/me/followed-companies/5')).toBe(true));
    });

    it('asks a visitor to sign in and sends nothing', async () => {
        const calls = open('/companies/5', { 'GET /api/v1/companies/5': { body: profile }, 'GET /api/v1/companies/5/jobs': none });
        await userEvent.click(await screen.findByRole('button', { name: 'Theo dõi ACME' }));
        expect(await screen.findByRole('dialog')).toBeInTheDocument();
        expect(calls.filter((c) => c.path.includes('followed'))).toEqual([]);
    });
});
