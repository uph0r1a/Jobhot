import { matchPath } from 'react-router-dom';
import type { Role } from '../types/api';

/**
 * Every address the app answers, and who may open it (DES-05, SCAN_RESULT §3f-C). Add a page here first: the router takes its guard from here, the links of the
 * header, footer and tab bar are typed with `RoutePath` (an unlisted address there does not compile), and a signed-in person is offered only what `canOpen` allows.
 * The servers keep their own copy of the paths (vercel.ts, deploy/Caddyfile); scripts/client-paths.test.ts fails when they disagree.
 */
export type Access = 'public' | 'guest' | 'seeker' | 'employer' | 'admin' | 'messaging' | 'signedIn';

export interface RouteRule {
    access: Access;
    /** The address has no page of its own and sends the visitor on. */
    redirectTo?: string;
    /** The page has its own sticky bottom bar, so the phone tab bar stays out of its way. */
    hidesTabBar?: boolean;
}

export const ROUTES = {
    '/': { access: 'public' },
    '/jobs': { access: 'public' },
    '/jobs/:id': { access: 'public', hidesTabBar: true },
    '/viec-lam/:slug': { access: 'public', hidesTabBar: true },
    '/companies': { access: 'public' },
    '/companies/:id': { access: 'public' },
    '/alerts/unsubscribe': { access: 'public' },
    '/contact': { access: 'public' },
    '/about': { access: 'public' },
    '/privacy': { access: 'public' },
    '/verify-email': { access: 'public' },
    '/terms': { access: 'public' },
    '/overview': { access: 'seeker' },
    '/saved': { access: 'seeker' },
    '/applications': { access: 'seeker' },
    '/messages': { access: 'messaging', hidesTabBar: true },
    '/account': { access: 'seeker' },
    '/notifications': { access: 'signedIn' },
    '/settings': { access: 'signedIn' },
    '/login': { access: 'guest' },
    '/register': { access: 'guest' },
    '/forgot-password': { access: 'guest' },
    '/employer': { access: 'employer' },
    '/admin': { access: 'admin' },
    '/dashboard': { access: 'public', redirectTo: '/admin' },
    '/home': { access: 'public', redirectTo: '/jobs' },
} as const satisfies Record<string, RouteRule>;

export type RoutePath = keyof typeof ROUTES;

/** The signed-in roles a restricted page is for; `null` for pages that do not require signing in. */
const ROLES: Record<Access, Role[] | null> = {
    public: null,
    guest: null,
    seeker: ['user'],
    employer: ['employer'],
    admin: ['admin'],
    messaging: ['user', 'employer'],
    signedIn: ['user', 'employer', 'admin'],
};

export const rolesFor = (path: RoutePath): Role[] | null => ROLES[ROUTES[path].access];

/**
 * Whether a link to `path` is worth showing to this visitor. Signed out (`null`), a restricted page is still offered: it asks the visitor to sign in and
 * brings them back. Signed in, a page for another role (403) or for guests only is not.
 */
export const canOpen = (path: RoutePath, role: Role | null): boolean => {
    if (role === null) return true;
    if (ROUTES[path].access === 'guest') return false;
    return rolesFor(path)?.includes(role) ?? true;
};

export const homePathFor = (role: Role | null): RoutePath => (role === 'admin' ? '/admin' : role === 'employer' ? '/employer' : '/jobs');

/** For the current address: does the page there bring its own bottom bar? */
export const hidesTabBar = (pathname: string): boolean =>
    (Object.keys(ROUTES) as RoutePath[]).some((path) => {
        const rule: RouteRule = ROUTES[path];
        return rule.hidesTabBar === true && matchPath(path, pathname) !== null;
    });
