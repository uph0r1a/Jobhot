import i18n from '../i18n';
import type { Job } from '../types/api';

/** Salary bands in million VND (NEW-75). The key goes in the URL; `SavedSearchService` reads the same `from-to` form for alerts. */
export const SALARY_BANDS = [
    {
        key: '0-10',
        get label() {
            return i18n.t('Đến 10 triệu');
        },
    },
    {
        key: '10-20',
        get label() {
            return i18n.t('10–20 triệu');
        },
    },
    {
        key: '20-30',
        get label() {
            return i18n.t('20–30 triệu');
        },
    },
    {
        key: '30-50',
        get label() {
            return i18n.t('30–50 triệu');
        },
    },
    {
        key: '50-',
        get label() {
            return i18n.t('Từ 50 triệu');
        },
    },
] as const;

export const POSTED_WITHIN = [
    {
        key: '1',
        get label() {
            return i18n.t('24 giờ qua');
        },
    },
    {
        key: '7',
        get label() {
            return i18n.t('7 ngày qua');
        },
    },
    {
        key: '30',
        get label() {
            return i18n.t('30 ngày qua');
        },
    },
] as const;

export type SalaryKey = (typeof SALARY_BANDS)[number]['key'] | '';
export type PostedKey = (typeof POSTED_WITHIN)[number]['key'] | '';

export const readSalary = (value: string | null): SalaryKey => SALARY_BANDS.find((band) => band.key === value)?.key ?? '';
export const readPosted = (value: string | null): PostedKey => POSTED_WITHIN.find((item) => item.key === value)?.key ?? '';

/** True when the posting's VND range overlaps the band. A posting with no number (negotiable, or paid in USD) matches no band. */
export const matchesSalary = (job: Job, band: SalaryKey): boolean => {
    if (!band) return true;
    if (job.salary_min === undefined && job.salary_max === undefined) return false;
    const [from, to] = band.split('-').map((part) => (part ? Number(part) * 1_000_000 : Infinity));
    return (job.salary_min ?? 0) <= (to ?? Infinity) && (job.salary_max ?? Infinity) >= (from ?? 0);
};

/** The API's `createdAt` is UTC without a zone suffix. */
export const matchesPosted = (job: Job, days: PostedKey, now: number = Date.now()): boolean => {
    if (!days) return true;
    const created = job.created_at ? Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(job.created_at) ? job.created_at : `${job.created_at}Z`) : NaN;
    return now - created <= Number(days) * 86_400_000;
};
