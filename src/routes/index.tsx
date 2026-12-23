import { lazy, Suspense, type ComponentType, type ReactElement } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import PublicRoute from './PublicRoute';
import PrivateRoute from './PrivateRoute';
import Skeleton from '../components/ui/Skeleton';
import AppProviders from '../providers/AppProviders';
import PublicLayout from '../components/layout/PublicLayout';
import AuthLayout from '../components/layout/AuthLayout';
import LandingPage from '../pages/Landing';
import JobsPage from '../pages/Jobs';
import NotFoundPage from '../pages/NotFound';
import ConsentBanner from '../components/system/ConsentBanner';
import { RouteErrorBoundary } from '../components/system/ErrorBoundary';
const JobDetailPage = lazy(() => import('../pages/JobDetail'));
const CompaniesPage = lazy(() => import('../pages/Companies'));
import LoginPage from '../pages/Login';
const RegisterPage = lazy(() => import('../pages/Register'));
const ForgotPasswordPage = lazy(() => import('../pages/ForgotPassword'));
const SavedPage = lazy(() => import('../pages/Saved'));
const MessagesPage = lazy(() => import('../pages/Messages'));
const ApplicationsPage = lazy(() => import('../pages/Applications'));
const AccountPage = lazy(() => import('../pages/Account'));
const EmployerPage = lazy(() => import('../pages/Employer'));
const AdminDashboard = lazy(() => import('../pages/Dashboard'));
const ContactPage = lazy(() => import('../pages/Contact'));
const AboutPage = lazy(() => import('../pages/About'));
const PrivacyPage = lazy(() => import('../pages/Privacy'));
const TermsPage = lazy(() => import('../pages/Terms'));

// UI-17: the landing page, the job list and the sign-in page are the entry points and stay in the first bundle; every other page is its own chunk, fetched when the route is opened,
// so a visitor does not download the employer and admin dashboards to read the job list. The fallback is as tall as a screen: the footer then starts below the fold, and the
// page that replaces it does not push the footer (a layout shift) in front of the reader.
const PageFallback = () => (
    <div role="status" aria-label="Đang tải trang" className="min-h-svh px-page py-8">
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

const seeker = (element: ReactElement) => <PrivateRoute allowedRoles={['user']}>{element}</PrivateRoute>;

const AppRoutes = () => (
    <BrowserRouter>
        <AppProviders>
            <RouteErrorBoundary>
            <Routes>
                <Route element={<PublicLayout />}>
                    <Route path="/" element={<PublicRoute landingMode><LandingPage /></PublicRoute>} />
                    <Route path="/jobs" element={<JobsPage />} />
                    <Route path="/jobs/:id" element={page(JobDetailPage)} />
                    <Route path="/companies" element={page(CompaniesPage)} />
                    <Route path="/contact" element={page(ContactPage)} />
                    <Route path="/about" element={page(AboutPage)} />
                    <Route path="/privacy" element={page(PrivacyPage)} />
                    <Route path="/terms" element={page(TermsPage)} />
                    <Route path="/saved" element={seeker(page(SavedPage))} />
                    <Route path="/applications" element={seeker(page(ApplicationsPage))} />
                    <Route path="/messages" element={<PrivateRoute allowedRoles={['user', 'employer']}>{page(MessagesPage)}</PrivateRoute>} />
                    <Route path="/account" element={seeker(page(AccountPage))} />
                    <Route path="*" element={<NotFoundPage />} />
                </Route>

                <Route element={<AuthLayout />}>
                    <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
                    <Route path="/register" element={<PublicRoute>{page(RegisterPage)}</PublicRoute>} />
                    <Route path="/forgot-password" element={<PublicRoute>{page(ForgotPasswordPage)}</PublicRoute>} />
                </Route>

                <Route path="/employer" element={<PrivateRoute allowedRoles={['employer']}>{page(EmployerPage)}</PrivateRoute>} />
                <Route path="/admin" element={<PrivateRoute allowedRoles={['admin']}>{page(AdminDashboard)}</PrivateRoute>} />

                <Route path="/dashboard" element={<Navigate to="/admin" replace />} />
                <Route path="/home" element={<Navigate to="/jobs" replace />} />

            </Routes>
            </RouteErrorBoundary>
            <ConsentBanner />
        </AppProviders>
    </BrowserRouter>
);

export default AppRoutes;
