import i18n from '../i18n';
import { lazy, Suspense, type ComponentType, type ReactElement } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import PublicRoute from './PublicRoute';
const nothing = () => ({ default: () => null });
// Not essential: if its chunk cannot be fetched (offline, new deploy) the page must still show.
const SessionWatcher = lazy(() => import('../components/system/SessionWatcher').catch(nothing));
const RouteMeta = lazy(() => import('./RouteMeta').catch(nothing));
import PrivateRoute from './PrivateRoute';
import { rolesFor, ROUTES, type RoutePath } from './manifest';
import Skeleton from '../components/ui/Skeleton';
import AppProviders from '../providers/AppProviders';
import PublicLayout from '../components/layout/PublicLayout';
import AuthLayout from '../components/layout/AuthLayout';
import LandingPage from '../pages/Landing';
import JobsPage from '../pages/Jobs';
import NotFoundPage from '../pages/NotFound';
// Not essential: if its chunk cannot be fetched (offline, new deploy) the page must still show.
const ConsentBanner = lazy(() => import('../components/system/ConsentBanner').catch(nothing));
import { RouteErrorBoundary } from '../components/system/ErrorBoundary';
const JobDetailPage = lazy(() => import('../pages/JobDetail'));
const CompaniesPage = lazy(() => import('../pages/Companies'));
const CompanyPage = lazy(() => import('../pages/Company'));
const UnsubscribePage = lazy(() => import('../pages/Unsubscribe'));
import LoginPage from '../pages/Login';
const RegisterPage = lazy(() => import('../pages/Register'));
const ForgotPasswordPage = lazy(() => import('../pages/ForgotPassword'));
const OverviewPage = lazy(() => import('../pages/Overview'));
const SavedPage = lazy(() => import('../pages/Saved'));
const MessagesPage = lazy(() => import('../pages/Messages'));
const ApplicationsPage = lazy(() => import('../pages/Applications'));
const AccountPage = lazy(() => import('../pages/Account'));
const NotificationsPage = lazy(() => import('../pages/Notifications'));
const SettingsPage = lazy(() => import('../pages/Settings'));
const EmployerPage = lazy(() => import('../pages/Employer'));
const AdminDashboard = lazy(() => import('../pages/Dashboard'));
const ContactPage = lazy(() => import('../pages/Contact'));
const AboutPage = lazy(() => import('../pages/About'));
const PrivacyPage = lazy(() => import('../pages/Privacy'));
const VerifyEmailPage = lazy(() => import('../pages/VerifyEmail'));
const TermsPage = lazy(() => import('../pages/Terms'));

// UI-17: the landing page, the job list and the sign-in page are the entry points and stay in the first bundle; every other page is its own chunk, fetched when the route is opened,
// so a visitor does not download the employer and admin dashboards to read the job list. The fallback is as tall as a screen: the footer then starts below the fold, and the
// page that replaces it does not push the footer (a layout shift) in front of the reader.
const PageFallback = () => (
    <div role="status" aria-label={i18n.t('Đang tải trang')} className="min-h-svh px-page py-8">
        <Skeleton className="mb-4 h-10 w-2/3 max-w-md" />
        <Skeleton className="mb-6 h-5 w-40" />
        <Skeleton className="h-64 max-w-3xl rounded-card" />
    </div>
);

const page = (Component: ComponentType) => (
    <Suspense fallback={<PageFallback />}>
        <Component />
    </Suspense>
);

// Who may open a page is written once, in the route manifest.
const guarded = (path: RoutePath, element: ReactElement) => <PrivateRoute allowedRoles={rolesFor(path) ?? []}>{element}</PrivateRoute>;

/** Everything inside the router, so the prerender step can draw it with its own (static) router. */
export const AppPages = () => (
        <AppProviders>
            <Suspense fallback={null}><SessionWatcher /></Suspense>
            <Suspense fallback={null}><RouteMeta /></Suspense>
            <RouteErrorBoundary>
            <Routes>
                <Route element={<PublicLayout />}>
                    <Route path="/" element={<PublicRoute landingMode><LandingPage /></PublicRoute>} />
                    <Route path="/jobs" element={<JobsPage />} />
                    <Route path="/jobs/:id" element={page(JobDetailPage)} />
                    <Route path="/viec-lam/:slug" element={page(JobDetailPage)} />
                    <Route path="/companies" element={page(CompaniesPage)} />
                    <Route path="/companies/:id" element={page(CompanyPage)} />
                    <Route path="/alerts/unsubscribe" element={page(UnsubscribePage)} />
                    <Route path="/contact" element={page(ContactPage)} />
                    <Route path="/about" element={page(AboutPage)} />
                    <Route path="/privacy" element={page(PrivacyPage)} />
                    <Route path="/verify-email" element={page(VerifyEmailPage)} />
                    <Route path="/terms" element={page(TermsPage)} />
                    <Route path="/overview" element={guarded('/overview', page(OverviewPage))} />
                    <Route path="/saved" element={guarded('/saved', page(SavedPage))} />
                    <Route path="/applications" element={guarded('/applications', page(ApplicationsPage))} />
                    <Route path="/messages" element={guarded('/messages', page(MessagesPage))} />
                    <Route path="/account" element={guarded('/account', page(AccountPage))} />
                    <Route path="/notifications" element={guarded('/notifications', page(NotificationsPage))} />
                    <Route path="/settings" element={guarded('/settings', page(SettingsPage))} />
                    <Route path="*" element={<NotFoundPage />} />
                </Route>

                <Route element={<AuthLayout />}>
                    <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
                    <Route path="/register" element={<PublicRoute>{page(RegisterPage)}</PublicRoute>} />
                    <Route path="/forgot-password" element={<PublicRoute>{page(ForgotPasswordPage)}</PublicRoute>} />
                </Route>

                <Route path="/employer" element={guarded('/employer', page(EmployerPage))} />
                <Route path="/admin" element={guarded('/admin', page(AdminDashboard))} />

                <Route path="/dashboard" element={<Navigate to={ROUTES['/dashboard'].redirectTo} replace />} />
                <Route path="/home" element={<Navigate to={ROUTES['/home'].redirectTo} replace />} />

            </Routes>
            </RouteErrorBoundary>
            <Suspense fallback={null}><ConsentBanner /></Suspense>
        </AppProviders>
);

const AppRoutes = () => (
    <BrowserRouter>
        <AppPages />
    </BrowserRouter>
);

export default AppRoutes;
