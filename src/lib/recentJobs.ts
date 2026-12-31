/** The jobs last opened in this browser (FEAT-15). Nothing is sent to the server. */

export interface RecentJob {
    id: number | string;
    title: string;
    company: string;
}

export const MAX_RECENT_JOBS = 6;
const STORAGE_KEY = 'jobhot:recent-jobs';

const isRecent = (value: unknown): value is RecentJob => {
    const job = value as RecentJob | null;
    return typeof job === 'object' && job !== null && (typeof job.id === 'number' || typeof job.id === 'string') && typeof job.title === 'string' && typeof job.company === 'string';
};

export const readRecentJobs = (): RecentJob[] => {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
        return Array.isArray(stored) ? stored.filter(isRecent).slice(0, MAX_RECENT_JOBS) : [];
    } catch {
        return [];
    }
};

export const rememberJob = ({ id, title, company }: RecentJob): void => {
    try {
        const others = readRecentJobs().filter((job) => String(job.id) !== String(id));
        localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id, title, company }, ...others].slice(0, MAX_RECENT_JOBS)));
    } catch {
        // storage refused (private mode, quota): the list is a convenience
    }
};

export const clearRecentJobs = (): void => {
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch {
        // nothing to clear where nothing can be stored
    }
};
