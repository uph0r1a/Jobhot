/** Saved job searches (UI-08). They stay in this browser, one list for whoever uses it (the session holds no account id); nothing is sent to the server, and there are no alerts yet (FEAT-15). */

export interface SavedSearch {
    /** The `/jobs` query string, without the `?`. */
    query: string;
    label: string;
}

export const MAX_SAVED_SEARCHES = 10;

const STORAGE_KEY = 'jobhot:saved-searches';

/** The parameters that make a search: the open job and tracking parameters are not part of it. */
const PARAMS = [
    'keyword',
    'location',
    'type',
    'type[]',
    'level',
    'level[]',
    'category',
    'category[]',
    'mode',
    'mode[]',
    'experience',
    'experience[]',
    'company',
    'company[]',
    'salary',
    'posted',
    'sort',
];

export const searchQuery = (params: URLSearchParams): string => {
    const kept = new URLSearchParams([...params].filter(([key, value]) => PARAMS.includes(key) && value));
    kept.sort();
    return kept.toString();
};

const isSavedSearch = (value: unknown): value is SavedSearch =>
    typeof value === 'object' && value !== null && typeof (value as SavedSearch).query === 'string' && typeof (value as SavedSearch).label === 'string';

export const readSavedSearches = (): SavedSearch[] => {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
        return Array.isArray(stored) ? stored.filter(isSavedSearch).slice(0, MAX_SAVED_SEARCHES) : [];
    } catch {
        return [];
    }
};

/** False when the browser refuses storage (private mode, quota), so the page can say the search was not kept. */
export const writeSavedSearches = (searches: SavedSearch[]): boolean => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(searches));
        return true;
    } catch {
        return false;
    }
};
