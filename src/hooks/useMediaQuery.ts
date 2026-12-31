import { useSyncExternalStore } from 'react';

const matcher = (query: string): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(query) : null);

/** Whether a CSS media query matches, following changes. False where the browser cannot tell. */
export default function useMediaQuery(query: string): boolean {
    return useSyncExternalStore(
        (notify) => {
            const list = matcher(query);
            list?.addEventListener('change', notify);
            return () => list?.removeEventListener('change', notify);
        },
        () => matcher(query)?.matches ?? false,
        () => false, // FEAT-33: the prerender step has no screen
    );
}
