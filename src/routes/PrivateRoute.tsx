import type { ReactElement } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { homePathFor, useSession } from '../lib/auth';
import type { Role } from '../types/api';

interface PrivateRouteProps {
    children: ReactElement;
    allowedRoles?: Role[];
}

const PrivateRoute = ({ children, allowedRoles }: PrivateRouteProps) => {
    const { token, role } = useSession();
    const location = useLocation();

    if (!token) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

    return allowedRoles && (!role || !allowedRoles.includes(role)) ? <Navigate to={role === 'user' ? '/' : homePathFor(role)} replace /> : children;
};

export default PrivateRoute;
