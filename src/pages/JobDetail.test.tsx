import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';
import JobDetail from './JobDetail';
import { saveSession } from '../lib/auth';
import { mockFetch } from '../test/fetchMock';
import { jobDto } from '../test/dto';

// SEC-11: React does not block `javascript:` in an href, so the page renders the company link only for http(s) addresses.
const renderJob = (website: string | null) => {
    mockFetch({
        'GET /api/v1/jobs/7': {
            body: {
                job: jobDto({ id: 7, title: 'Lập trình viên', company: 'Công ty A', companyInfo: { website, size: null, field: null, address: null, description: null } }),
                relatedJobs: [],
            },
        },
    });
    return render(
        <MemoryRouter initialEntries={['/jobs/7']}>
            <AppProviders>
                <Routes>
                    <Route path="/jobs/:id" element={<JobDetail />} />
                    <Route path="/viec-lam/:slug" element={<JobDetail />} />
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

// NEW-60: Apply / Save are for seekers. A visitor is asked to sign in when they press them; an employer or admin is not offered them at all.
describe('JobDetail — role-aware apply panel (NEW-60)', () => {
    afterEach(() => localStorage.clear());

    const open = (role: string | null) => {
        if (role) saveSession({ role });
        const calls = mockFetch({
            'GET /api/v1/jobs/7': { body: { job: jobDto({ id: 7, title: 'Lập trình viên', company: 'Công ty A' }), relatedJobs: [] } },
            'GET /api/v1/me/jobs/7/state': { body: { applied: false, saved: false } },
        });
        render(
            <MemoryRouter initialEntries={['/jobs/7']}>
                <AppProviders>
                    <Routes>
                        <Route path="/jobs/:id" element={<JobDetail />} />
                        <Route path="/viec-lam/:slug" element={<JobDetail />} />
                    </Routes>
                </AppProviders>
            </MemoryRouter>,
        );
        return calls;
    };

    it.each([null, 'user'])('offers Apply and Save to %s, in the side panel and in the sticky bar', async (role) => {
        open(role);
        await screen.findByRole('heading', { name: 'Lập trình viên' });
        expect(screen.getAllByRole('button', { name: 'Ứng tuyển ngay' })).toHaveLength(2);
        expect(screen.getAllByRole('button', { name: /Lưu việc làm/ })).toHaveLength(2);
    });

    it.each([
        ['employer', 'Bạn đang đăng nhập với tài khoản nhà tuyển dụng.', '/employer'],
        ['admin', 'Bạn đang đăng nhập với tài khoản quản trị.', '/admin'],
    ])('shows a %s a note instead of Apply and Save, and never asks for the seeker state', async (role, note, home) => {
        const calls = open(role);
        await screen.findByRole('heading', { name: 'Lập trình viên' });
        expect(screen.getByText(note)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Ứng tuyển/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Lưu việc làm/ })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Về trang/ })).toHaveAttribute('href', home);
        expect(calls.some((c) => c.path.includes('/me/jobs/'))).toBe(false);
    });
});

// UI-09: structured data for search engines, and sharing.
describe('JobDetail — JSON-LD and share (UI-09)', () => {
    const openJob = (job: Record<string, unknown>) => {
        mockFetch({
            'GET /api/v1/jobs/7': { body: { job: jobDto({ id: 7, title: 'Lập trình viên', company: 'Công ty A', salary: '10-15 triệu', deadline: '2999-01-31', ...job }), relatedJobs: [] } },
        });
        return render(
            <MemoryRouter initialEntries={['/jobs/7']}>
                <AppProviders>
                    <Routes>
                        <Route path="/jobs/:id" element={<JobDetail />} />
                        <Route path="/viec-lam/:slug" element={<JobDetail />} />
                    </Routes>
                </AppProviders>
            </MemoryRouter>,
        );
    };
    const ld = () => document.head.querySelector('script[type="application/ld+json"]');

    afterEach(() => vi.unstubAllGlobals());

    it('puts a JobPosting in the head, as text that cannot close the tag, and removes it when the page goes', async () => {
        const { unmount } = openJob({ description: '</script><img src=x>' });
        await screen.findByRole('heading', { name: 'Lập trình viên' });
        await waitFor(() => expect(ld()).not.toBeNull());
        expect(ld()?.textContent).not.toContain('</script>');
        const data = JSON.parse(ld()?.textContent ?? '{}');
        expect(data['@type']).toBe('JobPosting');
        expect(data.baseSalary.value.minValue).toBe(10_000_000);
        unmount();
        expect(ld()).toBeNull();
    });

    it('does not publish a job whose deadline has passed', async () => {
        openJob({ deadline: '2020-01-01' });
        await screen.findByRole('heading', { name: 'Lập trình viên' });
        expect(ld()).toBeNull();
    });

    const share = async () => userEvent.click(await screen.findByRole('button', { name: 'Chia sẻ việc làm' }));

    it('shares the job’s own address through the system sheet, offered inside the share dialog', async () => {
        const system = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { ...navigator, share: system });
        openJob({});
        await share();
        await userEvent.click(screen.getByRole('button', { name: 'Ứng dụng khác' }));
        expect(system).toHaveBeenCalledWith(expect.objectContaining({ title: 'Lập trình viên', url: expect.stringContaining('/viec-lam/lap-trinh-vien-7') }));
    });

    it('prints the posting, with its address, and only in the light theme', async () => {
        const print = vi.fn();
        vi.stubGlobal('print', print);
        document.documentElement.dataset['theme'] = 'dark';
        openJob({});
        await userEvent.click(await screen.findByRole('button', { name: 'In tin tuyển dụng' }));
        expect(print).toHaveBeenCalledOnce();

        window.dispatchEvent(new Event('beforeprint'));
        expect(document.documentElement.dataset['theme']).toBe('light');
        window.dispatchEvent(new Event('afterprint'));
        expect(document.documentElement.dataset['theme']).toBe('dark');
        delete document.documentElement.dataset['theme'];

        expect(screen.getByText(/Xem và ứng tuyển tại:/)).toHaveTextContent('/viec-lam/lap-trinh-vien-7');
    });
});
