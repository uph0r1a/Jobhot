import type { ReactElement } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { homePathFor, useSession } from '../lib/auth';

const AUTH_PAGES = ['/login', '/register', '/forgot-password'];

interface PublicRouteProps {
    children: ReactElement;
    landingMode?: boolean;
}

const PublicRoute = ({ children, landingMode = false }: PublicRouteProps) => {
    const { isLoggedIn, role, rememberMe } = useSession();
    const { pathname, state } = useLocation();

    const isAuthPage = AUTH_PAGES.includes(pathname);
    const shouldRedirect = (landingMode && isLoggedIn && rememberMe) || (isAuthPage && isLoggedIn);

    if (!shouldRedirect) return children;

    // Job seekers who were sent to /login from a page (save/apply/saved…) go back to it.
    const from = (state as { from?: string } | null)?.from;
    return <Navigate to={role === 'user' && from && !AUTH_PAGES.includes(from) ? from : homePathFor(role)} replace />;
};

export default PublicRoute;
