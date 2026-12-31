import i18n from '../i18n';
import type { Job } from '../types/api';

/** The result orders of the job search (UI-08). The URL holds the key; no key means the server's order (sponsored first, then newest). */
export const SORTS = [
    {
        key: '',
        get label() {
            return i18n.t('Mới nhất');
        },
    },
    {
        key: 'deadline',
        get label() {
            return i18n.t('Sắp hết hạn');
        },
    },
    {
        key: 'salary',
        get label() {
            return i18n.t('Lương cao nhất');
        },
    },
] as const;

export type SortKey = (typeof SORTS)[number]['key'];

export const readSort = (value: string | null): SortKey => SORTS.find((sort) => sort.key === value)?.key ?? '';

// Missing values go last in both orders. Ties keep the server's order, as Array.sort is stable.
const deadlineOf = (job: Job): number => (job.deadline ? Date.parse(job.deadline) : NaN) || Number.MAX_SAFE_INTEGER;

export const sortJobs = (jobs: Job[], sort: SortKey): Job[] => {
    if (sort === 'deadline') return [...jobs].sort((a, b) => deadlineOf(a) - deadlineOf(b));
    if (sort === 'salary') return [...jobs].sort((a, b) => (b.salary_value ?? -1) - (a.salary_value ?? -1));
    return jobs;
};
