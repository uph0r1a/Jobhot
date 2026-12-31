// NEW-168: where a person was when the login prompt sent them away, so sign-up and sign-in can bring them back. Coming back opens the page; it does nothing on it.
const KEY = 'jobhot.returnTo';
const BASE = 'https://app.invalid';

/** `value` as an in-app address (path, query and fragment), or undefined. Another site, and the sign-in pages themselves, are not destinations. */
export const safeReturnPath = (value: unknown): string | undefined => {
    if (typeof value !== 'string' || !value.startsWith('/')) return undefined;
    const url = new URL(value, BASE);
    if (url.origin !== BASE || url.pathname.startsWith('//') || ['/login', '/register'].includes(url.pathname)) return undefined;
    return url.pathname + url.search + url.hash;
};

/** An outside sign-in (Google and the like) reloads the app, so the address waits in this tab's storage. */
export const keepReturnPath = (value: unknown): void => {
    try {
        const path = safeReturnPath(value);
        if (path) sessionStorage.setItem(KEY, path);
        else sessionStorage.removeItem(KEY);
    } catch {
        // Storage is blocked: the person lands on their home page.
    }
};

export const takeReturnPath = (): string | undefined => {
    try {
        const path = safeReturnPath(sessionStorage.getItem(KEY));
        sessionStorage.removeItem(KEY);
        return path;
    } catch {
        return undefined;
    }
};
