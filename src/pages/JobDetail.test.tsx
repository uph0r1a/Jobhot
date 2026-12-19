import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';
import JobDetail from './JobDetail';
import { mockFetch } from '../test/fetchMock';

// SEC-11: React does not block `javascript:` in an href, so the page renders the company link only for http(s) addresses.
const renderJob = (website: string | null) => {
    mockFetch({
        'GET /api/v1/jobs/7': {
            body: {
                job: { id: 7, title: 'Lập trình viên', company: 'Công ty A', companyInfo: website === null ? null : { website } },
                relatedJobs: [],
            },
        },
    });
    return render(
        <MemoryRouter initialEntries={['/jobs/7']}>
            <AppProviders>
                <Routes>
                    <Route path="/jobs/:id" element={<JobDetail />} />
                </Routes>
            </AppProviders>
        </MemoryRouter>,
    );
};

describe('JobDetail — company website link (SEC-11)', () => {
    it('renders an https address as an external link that cannot reach back into the page', async () => {
        renderJob('https://example.com/about');
        await screen.findByRole('heading', { name: 'Lập trình viên' });
        const link = document.querySelector('a[href="https://example.com/about"]');
        expect(link).not.toBeNull();
        expect(link?.getAttribute('rel')).toContain('noopener');
        expect(link?.getAttribute('target')).toBe('_blank');
    });

    it.each(['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', '//evil.example', 'example.com'])(
        'does not render %s as a link',
        async (website) => {
            renderJob(website);
            await screen.findByRole('heading', { name: 'Lập trình viên' });
            expect(document.querySelector(`a[href="${website}"]`)).toBeNull();
            expect([...document.querySelectorAll('a')].some((a) => /^(javascript|data|vbscript):/i.test(a.getAttribute('href') ?? ''))).toBe(false);
        },
    );
});
