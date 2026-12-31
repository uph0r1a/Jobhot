/**
 * BUG-36: which rating this browser gave, so sending again replaces it instead of adding a vote. The id is random and says nothing about the person;
 * it is forgotten after a day, the same window the server keeps (`RatingPolicy.Window`), so someone else on a shared computer later rates anew.
 */
const KEY = 'jobhot:rating';
export const RATING_WINDOW_MS = 24 * 3_600_000;

export interface RatingSubmission {
    id: string;
    /** When the id was first used. */
    at: number;
    /** The stars the server accepted; 0 while no send has succeeded. */
    rating: number;
}

const newId = (): string => {
    // `randomUUID` exists only on https and localhost; the fallback builds the same version-4 form.
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const hex = Array.from(bytes, (byte, i) => (i === 6 ? (byte & 0x0f) | 0x40 : i === 8 ? (byte & 0x3f) | 0x80 : byte).toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export const readRating = (now: number = Date.now()): RatingSubmission | null => {
    try {
        const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<RatingSubmission> | null;
        if (!stored || typeof stored.id !== 'string' || typeof stored.at !== 'number' || typeof stored.rating !== 'number') return null;
        return now - stored.at < RATING_WINDOW_MS && now >= stored.at ? { id: stored.id, at: stored.at, rating: stored.rating } : null;
    } catch {
        return null; // blocked storage or a damaged value
    }
};

export const saveRating = (submission: RatingSubmission): void => {
    try {
        localStorage.setItem(KEY, JSON.stringify(submission));
    } catch {
        // Blocked storage: the page still holds the id in memory, so a retry without reloading stays one vote.
    }
};

export const forgetRating = (): void => {
    try {
        localStorage.removeItem(KEY);
    } catch {
        // nothing stored
    }
};

export const startRating = (now: number = Date.now()): RatingSubmission => ({ id: newId(), at: now, rating: 0 });
