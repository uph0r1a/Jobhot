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
    const { token, role } = useSession();
    const location = useLocation();

    if (!token) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

    // Signed in with the wrong role: say so (403) instead of sending the visitor somewhere else without a word.
    return allowedRoles && (!role || !allowedRoles.includes(role)) ? <Forbidden /> : children;
};

export default PrivateRoute;
