import { useEffect } from 'react';

// FEAT-29: an admin list keeps its search, filters, sort and page in the address, so a reload or a shared link shows the
// same rows. Written with history.replaceState: no new history entry per keystroke, and the lists need no router.

/** The value in the address, or the fallback when it is missing or not one the list accepts. */
export const fromUrl = (key: string, fallback: string, allowed?: readonly string[]): string => {
    const value = new URLSearchParams(window.location.search).get(key);
    return value !== null && (!allowed || allowed.includes(value)) ? value : fallback;
};

export const pageFromUrl = (): number => Math.max(1, Math.floor(Number(fromUrl('page', '1'))) || 1);

/** Writes each [value, default] pair to the address; a value equal to its default is left out. */
export const useUrlFilters = (filters: Record<string, [string | number, string | number]>): void => {
    const state = JSON.stringify(filters);
    useEffect(() => {
        const url = new URL(window.location.href);
        for (const [key, [value, fallback]] of Object.entries(JSON.parse(state) as typeof filters)) {
            if (value === fallback) url.searchParams.delete(key);
            else url.searchParams.set(key, String(value));
        }
        window.history.replaceState(window.history.state, '', url);
    }, [state]);
};
