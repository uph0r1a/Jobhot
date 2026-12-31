// FEAT-08: accent-insensitive matching for job search, the same rule as `SearchText.cs` (the e-mail digest).
export const fold = (text: string): string =>
    text
        .normalize('NFD')
        .replace(/\p{Mn}/gu, '')
        .toLowerCase()
        .replace(/đ/g, 'd');

/** True when every word of the query occurs somewhere in the fields. An empty query matches. */
export const matchesText = (query: string, ...fields: Array<string | null | undefined>): boolean => {
    const haystack = fold(fields.filter(Boolean).join('\n'));
    return fold(query)
        .split(' ')
        .every((word) => haystack.includes(word));
};

export const MAX_SUGGESTIONS = 6;

/** Distinct values containing what was typed, those that start with it first. */
export const suggest = (typed: string, values: Iterable<string>): string[] => {
    const needle = fold(typed.trim());
    if (needle.length < 2) return [];
    const found = [...new Set(values)].filter((value) => fold(value).includes(needle) && fold(value) !== needle);
    return found.sort((a, b) => Number(!fold(a).startsWith(needle)) - Number(!fold(b).startsWith(needle)) || a.localeCompare(b, 'vi')).slice(0, MAX_SUGGESTIONS);
};
