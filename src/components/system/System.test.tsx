import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NotFound from '../../pages/NotFound';
import PrivateRoute from '../../routes/PrivateRoute';
import { clearSession, saveSession } from '../../lib/auth';
import { CONSENT_KEY, diagnosticsAllowed, resetConsent } from '../../lib/consent';
import { clearMaintenance } from '../../lib/maintenance';
import { rest } from '../../lib/api';
import { resetErrorReporting } from '../../lib/errorReporting';
import { mockFetch } from '../../test/fetchMock';
import AppProviders from '../../providers/AppProviders';
import ConsentBanner from './ConsentBanner';
import { ErrorBoundary, isChunkLoadError, RouteErrorBoundary } from './ErrorBoundary';
import MaintenanceGate from './MaintenanceGate';

const wrap = (ui: React.ReactElement, path = '/') =>
    render(
        <MemoryRouter initialEntries={[path]}>
            <AppProviders>{ui}</AppProviders>
        </MemoryRouter>,
    );

beforeEach(() => {
    localStorage.clear();
    resetConsent();
    resetErrorReporting();
    clearMaintenance();
    clearSession();
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('404 (UI-14)', () => {
    it('says so, offers the way out, and asks search engines not to index it', () => {
        wrap(<NotFound />);
        expect(screen.getByRole('heading', { level: 1, name: 'Không tìm thấy trang' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/');
        expect(screen.getByRole('link', { name: 'Xem việc làm' })).toHaveAttribute('href', '/jobs');
        expect(document.head.querySelector('meta[name="robots"][content="noindex"]')).not.toBeNull();
    });

    it('removes the noindex tag again when the page goes away', () => {
        const { unmount } = wrap(<NotFound />);
        unmount();
        expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
    });
});

describe('403 (UI-14)', () => {
    const open = (role: string | null) => {
        if (role) saveSession({ token: 't', role });
        else clearSession();
        return render(
            <MemoryRouter initialEntries={['/admin']}>
                <AppProviders>
                    <Routes>
                        <Route
                            path="/admin"
                            element={
                                <PrivateRoute allowedRoles={['admin']}>
                                    <p>admin area</p>
                                </PrivateRoute>
                            }
                        />
                        <Route path="/login" element={<p>login page</p>} />
                    </Routes>
                </AppProviders>
            </MemoryRouter>,
        );
    };

    it('a signed-in employer on an admin page sees 403, with the way back to their own dashboard', () => {
        open('employer');
        expect(screen.getByRole('heading', { level: 1, name: /không có quyền/ })).toBeInTheDocument();
        expect(screen.queryByText('admin area')).toBeNull();
        expect(screen.getByRole('link', { name: /bảng điều khiển/i })).toHaveAttribute('href', '/employer');
    });

    it('the right role gets the page, and a visitor who is not signed in still goes to the login page', () => {
        open('admin');
        expect(screen.getByText('admin area')).toBeInTheDocument();
    });

    it('not signed in: login, not 403', () => {
        open(null);
        expect(screen.getByText('login page')).toBeInTheDocument();
    });
});

describe('500: ErrorBoundary (UI-14)', () => {
    const Boom = ({ message = 'kaboom' }: { message?: string }): never => {
        throw new Error(message);
    };
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('replaces a page that throws with the 500 page and a reload button', () => {
        const reload = vi.fn();
        vi.stubGlobal('location', { ...window.location, reload });
        wrap(
            <ErrorBoundary>
                <Boom />
            </ErrorBoundary>,
        );
        expect(screen.getByRole('heading', { level: 1, name: 'Đã xảy ra lỗi' })).toBeInTheDocument();
        expect(screen.queryByText('kaboom')).toBeNull();
        return userEvent.click(screen.getByRole('button', { name: 'Tải lại trang' })).then(() => expect(reload).toHaveBeenCalled());
    });

    it('a page that could not be downloaded after a new deploy says there is a new version', () => {
        wrap(
            <ErrorBoundary>
                <Boom message="Failed to fetch dynamically imported module: https://x/assets/Saved-abc.js" />
            </ErrorBoundary>,
        );
        expect(screen.getByRole('heading', { level: 1, name: 'Đã có phiên bản mới của JobHot' })).toBeInTheDocument();
    });

    it('isChunkLoadError knows the Chrome, Safari, Firefox and webpack wording and not ordinary errors', () => {
        for (const text of ['Failed to fetch dynamically imported module: a', 'Importing a module script failed.', 'error loading dynamically imported module', 'Loading chunk 3 failed.']) {
            expect(isChunkLoadError(new Error(text))).toBe(true);
        }
        expect(isChunkLoadError(new Error('x is undefined'))).toBe(false);
    });

    it('goes back to normal when the visitor moves to another page', async () => {
        const Nav = () => {
            const navigate = useNavigate();
            return (
                <button type="button" onClick={() => void navigate('/ok')}>
                    go
                </button>
            );
        };
        render(
            <MemoryRouter initialEntries={['/bad']}>
                <Nav />
                <RouteErrorBoundary>
                    <Routes>
                        <Route path="/bad" element={<Boom />} />
                        <Route path="/ok" element={<p>fine page</p>} />
                    </Routes>
                </RouteErrorBoundary>
            </MemoryRouter>,
        );
        expect(screen.getByText('Đã xảy ra lỗi')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'go' }));
        expect(screen.getByText('fine page')).toBeInTheDocument();
    });

    it('reports the error only when the visitor has agreed', () => {
        const fetchSpy = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
        vi.stubGlobal('fetch', fetchSpy);
        wrap(
            <ErrorBoundary>
                <Boom message="no consent" />
            </ErrorBoundary>,
        );
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});

describe('503: maintenance (UI-14)', () => {
    it('a 503 from the API shows the maintenance screen, which comes back by itself when the API answers', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        let up = false;
        mockFetch({ 'GET /api/v1/jobs': () => (up ? { status: 200, body: { items: [], page: 1, pageSize: 1, total: 0 } } : { status: 503, body: null }), 'GET /api/v1/x': { status: 503 } });
        wrap(
            <MaintenanceGate>
                <p>the app</p>
            </MaintenanceGate>,
        );
        expect(screen.getByText('the app')).toBeInTheDocument();

        await act(async () => {
            await rest('/x', { auth: false });
        });
        expect(screen.getByRole('heading', { level: 1, name: 'JobHot đang bảo trì' })).toBeInTheDocument();
        expect(screen.queryByText('the app')).toBeNull();

        await act(async () => {
            await vi.advanceTimersByTimeAsync(30_000);
        });
        expect(screen.getByRole('heading', { level: 1, name: 'JobHot đang bảo trì' })).toBeInTheDocument();

        up = true;
        await act(async () => {
            await vi.advanceTimersByTimeAsync(30_000);
        });
        expect(screen.getByText('the app')).toBeInTheDocument();
    });

    it('the Thử lại button checks at once', async () => {
        mockFetch({ 'GET /api/v1/jobs': { status: 200, body: {} }, 'GET /api/v1/x': { status: 503 } });
        wrap(
            <MaintenanceGate>
                <p>the app</p>
            </MaintenanceGate>,
        );
        await act(async () => {
            await rest('/x', { auth: false });
        });
        await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
        expect(await screen.findByText('the app')).toBeInTheDocument();
    });
});

describe('consent banner (UI-14)', () => {
    it('shows on the first visit with two equal choices and a link to the policy; nothing is allowed yet', () => {
        wrap(<ConsentBanner />);
        expect(screen.getByRole('region', { name: 'Quyền riêng tư của bạn' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Chỉ dùng phần cần thiết' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Cho phép báo cáo lỗi' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Chính sách quyền riêng tư' })).toHaveAttribute('href', '/privacy');
        expect(diagnosticsAllowed()).toBe(false);
    });

    it('"necessary only" closes it, keeps the choice with its date, and reports stay off', async () => {
        wrap(<ConsentBanner />);
        await userEvent.click(screen.getByRole('button', { name: 'Chỉ dùng phần cần thiết' }));
        expect(screen.queryByRole('region', { name: 'Quyền riêng tư của bạn' })).toBeNull();
        const stored = JSON.parse(localStorage.getItem(CONSENT_KEY) ?? '{}') as { diagnostics?: boolean; at?: string; v?: number };
        expect(stored).toMatchObject({ v: 1, diagnostics: false });
        expect(Date.parse(stored.at ?? '')).not.toBeNaN();
        expect(diagnosticsAllowed()).toBe(false);
    });

    it('"allow error reports" turns them on, and a stored choice means the banner does not come back after a reload', async () => {
        const { unmount } = wrap(<ConsentBanner />);
        await userEvent.click(screen.getByRole('button', { name: 'Cho phép báo cáo lỗi' }));
        expect(diagnosticsAllowed()).toBe(true);
        unmount();
        resetConsent();
        wrap(<ConsentBanner />);
        expect(screen.queryByRole('region', { name: 'Quyền riêng tư của bạn' })).toBeNull();
        expect(diagnosticsAllowed()).toBe(true);
    });

    it('an old or damaged stored value counts as no answer', () => {
        localStorage.setItem(CONSENT_KEY, JSON.stringify({ v: 0, diagnostics: true, at: 'x' }));
        resetConsent();
        expect(diagnosticsAllowed()).toBe(false);
        localStorage.setItem(CONSENT_KEY, '{not json');
        resetConsent();
        expect(diagnosticsAllowed()).toBe(false);
    });
});
