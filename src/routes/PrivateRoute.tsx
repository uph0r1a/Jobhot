import i18n from '../i18n';
import type { ReactElement } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useSession } from '../lib/auth';
import Forbidden from '../pages/Forbidden';
import type { Role } from '../types/api';

interface PrivateRouteProps {
    children: ReactElement;
    allowedRoles?: Role[];
}

const PrivateRoute = ({ children, allowedRoles }: PrivateRouteProps) => {
    const { isLoggedIn, ready, role } = useSession();
    const location = useLocation();

    // The cookie cannot be read here: wait for GET /me (restoreSession) before deciding that the visitor is signed out.
    if (!ready) return <div role="status" aria-label={i18n.t('Đang kiểm tra phiên đăng nhập')} className="min-h-[50vh]" />;
    if (!isLoggedIn) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

    // Signed in with the wrong role: say so (403) instead of sending the visitor somewhere else without a word.
    return allowedRoles && (!role || !allowedRoles.includes(role)) ? <Forbidden /> : children;
};

export default PrivateRoute;
