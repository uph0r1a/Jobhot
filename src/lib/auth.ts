import { useSyncExternalStore } from 'react';
import type { Role } from '../types/api';

const KEYS = ['token', 'role', 'name', 'email', 'industry', 'company', 'avatar', 'rememberMe'] as const;
type SessionKey = (typeof KEYS)[number];
const EVENT = 'jobhot:session';

export interface Session {
    token: string | null;
    /** Stored as a plain string; narrowed to `Role` here because the API only ever issues these three. */
    role: Role | null;
    name: string | null;
    email: string | null;
    industry: string | null;
    company: string | null;
    avatar: string | null;
    rememberMe: boolean;
    isLoggedIn: boolean;
}

type SessionValues = Partial<Record<Exclude<SessionKey, 'rememberMe'>, string | null | undefined>>;

const read = (): Session => {
    const get = (key: SessionKey) => localStorage.getItem(key);

    return {
        token: get('token'),
        role: get('role') as Role | null,
        name: get('name'),
        email: get('email'),
        industry: get('industry'),
        company: get('company'),
        avatar: get('avatar'),
        rememberMe: get('rememberMe') === 'true',
        isLoggedIn: Boolean(get('token')),
    };
};

let snapshot = read();
const listeners = new Set<() => void>();

const refresh = () => {
    snapshot = read();
    listeners.forEach((listener) => listener());
};

if (typeof window !== 'undefined') {
    window.addEventListener('storage', refresh);
    window.addEventListener(EVENT, refresh);
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const getSession = (): Session => snapshot;
export const useSession = (): Session => useSyncExternalStore(subscribe, getSession, getSession);

const notify = () => window.dispatchEvent(new Event(EVENT));

export const saveSession = ({ rememberMe, ...values }: SessionValues & { rememberMe?: boolean }): void => {
    KEYS.forEach((key) => localStorage.removeItem(key));
    Object.entries(values).forEach(([key, value]) => value && localStorage.setItem(key, value));
    if (rememberMe) localStorage.setItem('rememberMe', 'true');
    notify();
};

/** Update individual fields (e.g. after editing the profile). `null`/'' removes the key. */
export const patchSession = (values: SessionValues): void => {
    Object.entries(values).forEach(([key, value]) => (value ? localStorage.setItem(key, value) : localStorage.removeItem(key)));
    notify();
};

export const clearSession = (): void => {
    KEYS.forEach((key) => localStorage.removeItem(key));
    notify();
};

export const homePathFor = (role: Role | null): string => (role === 'admin' ? '/admin' : role === 'employer' ? '/employer' : '/jobs');
