import { useSyncExternalStore } from 'react';

/** The theme switch (NEW-140). "system" stores nothing and leaves `data-theme` off, so the CSS follows `prefers-color-scheme`. */
export type ThemeChoice = 'system' | 'light' | 'dark';

export const THEME_KEY = 'jobhot:theme';

const listeners = new Set<() => void>();
/** Holds the choice for this page when the browser refuses storage. */
let unsaved: ThemeChoice | null = null;

export const readTheme = (): ThemeChoice => {
    if (unsaved) return unsaved;
    try {
        const stored = localStorage.getItem(THEME_KEY);
        return stored === 'light' || stored === 'dark' ? stored : 'system';
    } catch {
        return 'system';
    }
};

/** Sets `data-theme` and the browser-bar colour. index.html holds one `theme-color` tag per system setting; a forced theme gives both the same one. */
export const applyTheme = (choice: ThemeChoice): void => {
    if (choice === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', choice);

    const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
    for (const meta of metas) {
        if (!meta.hasAttribute('data-own')) meta.setAttribute('data-own', meta.getAttribute('content') ?? '');
    }
    const chosen = metas.find((meta) => meta.getAttribute('media')?.includes(choice))?.getAttribute('data-own');
    for (const meta of metas) meta.setAttribute('content', chosen ?? meta.getAttribute('data-own') ?? '');
};

export const setTheme = (choice: ThemeChoice): void => {
    try {
        if (choice === 'system') localStorage.removeItem(THEME_KEY);
        else localStorage.setItem(THEME_KEY, choice);
        unsaved = null;
    } catch {
        unsaved = choice;
    }
    applyTheme(choice);
    listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
    // Another tab changed it.
    const onStorage = (event: StorageEvent) => {
        if (event.key !== THEME_KEY && event.key !== null) return;
        applyTheme(readTheme());
        listener();
    };
    listeners.add(listener);
    window.addEventListener('storage', onStorage);
    return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', onStorage);
    };
};

export const useTheme = (): ThemeChoice => useSyncExternalStore(subscribe, readTheme, () => 'system');
