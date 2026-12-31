import { useSyncExternalStore } from 'react';
import type { Role } from '../types/api';
import * as schemas from './apiSchemas';
import { REST_URL } from './config';

// SEC-10: the sign-in token lives in an HttpOnly cookie that JavaScript cannot read. What the page needs to draw the header (name, role, avatar) is kept
// IN MEMORY only, filled by the login answer or by GET /me when the app starts (`restoreSession`), so it is never an editable copy in localStorage.
// localStorage keeps two non-sensitive flags: `rememberMe` (the checkbox) and `signedIn` (a hint that a cookie may exist, so an anonymous visitor
// does not call /me on every page load).

/** Sent on every API call from the web app: tells the API to use the session cookie, and is the CSRF header for state-changing calls. */
export const CLIENT_HEADERS = { 'X-JobHot-Client': 'web' } as const;

const REMEMBER_KEY = 'rememberMe';
const SIGNED_IN_KEY = 'signedIn';

type Profile = {
    role: Role | null;
    name: string | null;
    email: string | null;
    industry: string | null;
    company: string | null;
    avatar: string | null;
};

export interface Session extends Profile {
    rememberMe: boolean;
    isLoggedIn: boolean;
    /** False only while `restoreSession` is asking the API who the visitor is; route guards wait for it. */
    ready: boolean;
}

type SessionValues = Partial<Record<keyof Profile, string | null | undefined>>;

const EMPTY: Profile = { role: null, name: null, email: null, industry: null, company: null, avatar: null };

let profile: Profile = EMPTY;
let ready = true;

const flag = (key: string): string | null => {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
};

const setFlag = (key: string, value: string | null): void => {
    try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
    } catch {
        // Storage can be blocked (private mode, quota); the session still works for this page view.
    }
};

const build = (): Session => ({ ...profile, rememberMe: flag(REMEMBER_KEY) === 'true', isLoggedIn: profile.role !== null, ready });

let snapshot = build();
const listeners = new Set<() => void>();

const publish = () => {
    snapshot = build();
    listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const getSession = (): Session => snapshot;
export const useSession = (): Session => useSyncExternalStore(subscribe, getSession, getSession);

const clean = (values: SessionValues): Partial<Profile> => {
    const next: Partial<Profile> = {};
    (Object.keys(values) as (keyof Profile)[]).forEach((key) => {
        const value = values[key];
        (next as Record<string, string | null>)[key] = value ? value : null;
    });
    return next;
};

/** Called after a successful sign-in: the user comes from the login answer, the token is already in the cookie. */
export const saveSession = ({ rememberMe, ...values }: SessionValues & { rememberMe?: boolean }): void => {
    profile = { ...EMPTY, ...clean(values) };
    ready = true;
    setFlag(SIGNED_IN_KEY, profile.role ? '1' : null);
    setFlag(REMEMBER_KEY, rememberMe ? 'true' : null);
    publish();
};

/** Update individual fields (e.g. after editing the profile). `null`/'' clears the field. */
export const patchSession = (values: SessionValues): void => {
    profile = { ...profile, ...clean(values) };
    publish();
};

/** Forgets the user in this page (and the two flags). It does not touch the cookie: use `signOut` for that. */
export const clearSession = (): void => {
    profile = EMPTY;
    ready = true;
    setFlag(SIGNED_IN_KEY, null);
    setFlag(REMEMBER_KEY, null);
    publish();
};

/** FEAT-12: the server refused the session. Remembered so SessionWatcher can say why the person is signed out. */
export const expireSession = (): void => {
    try {
        sessionStorage.setItem('jobhot.expired', '1');
    } catch {
        // Storage blocked: the person is still signed out, without the explanation.
    }
    clearSession();
};

/** Sign out: asks the API to clear the cookie (best effort: an unreachable server does not block it) and forgets the user here. */
export const signOut = (): void => {
    if (typeof fetch === 'function') {
        void fetch(`${REST_URL}/auth/logout`, { method: 'POST', credentials: 'include', headers: { ...CLIENT_HEADERS } }).catch(() => undefined);
    }
    clearSession();
};

/**
 * Asks the API who the cookie belongs to. Call once before the first render. Skipped when no sign-in was ever made in this browser; a 401 (expired or
 * revoked) or a network error leaves the visitor signed out. Guards wait on `ready`.
 */
export const restoreSession = async (): Promise<void> => {
    if (flag(SIGNED_IN_KEY) !== '1') return;

    ready = false;
    publish();

    try {
        const response = await fetch(`${REST_URL}/me`, { credentials: 'include', headers: { Accept: 'application/json', ...CLIENT_HEADERS } });
        if (response.ok) {
            const checked = schemas.sessionUser.safeParse(await response.json());
            const user = checked.success ? checked.data : undefined;
            profile = user ? { ...EMPTY, ...clean({ role: user.role, name: user.name, email: user.email, industry: user.industry, company: user.company, avatar: user.avatar }) } : EMPTY;
        } else {
            if (response.status === 401) expireSession();
            profile = EMPTY;
        }
    } catch {
        profile = EMPTY;
    }

    ready = true;
    if (profile.role === null) setFlag(SIGNED_IN_KEY, null);
    publish();
};

export { homePathFor } from '../routes/manifest';
