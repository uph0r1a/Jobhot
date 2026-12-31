import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_SAVED_SEARCHES, readSavedSearches, searchQuery, writeSavedSearches } from './savedSearches';

afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
});

describe('saved searches (UI-08)', () => {
    it('keeps only what makes a search, in one order', () => {
        expect(searchQuery(new URLSearchParams('job=7&utm=x&sort=salary&keyword=kế&location='))).toBe(searchQuery(new URLSearchParams('keyword=kế&sort=salary')));
        expect(searchQuery(new URLSearchParams('job=7'))).toBe('');
    });

    it('reads back what was written, at most the limit, and ignores damaged storage', () => {
        const many = Array.from({ length: 12 }, (_, i) => ({ query: `keyword=${i}`, label: `${i}` }));
        expect(writeSavedSearches(many)).toBe(true);
        expect(readSavedSearches()).toHaveLength(MAX_SAVED_SEARCHES);
        localStorage.setItem('jobhot:saved-searches', '{not json');
        expect(readSavedSearches()).toEqual([]);
        localStorage.setItem('jobhot:saved-searches', '[1,{"query":"a","label":"b"}]');
        expect(readSavedSearches()).toEqual([{ query: 'a', label: 'b' }]);
    });

    it('says so when the browser refuses to store', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('quota');
        });
        expect(writeSavedSearches([])).toBe(false);
    });
});
