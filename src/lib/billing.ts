import i18n from '../i18n';
/** Plans as `BillingCatalog` in the API defines them (the API is what charges); billing.test.ts keeps the two in step. Prices are whole VND. */
export const PLANS = [
    {
        name: 'Free',
        price: 0,
        credits: 0,
        days: 0,
        get description() {
            return i18n.t('Cho nhu cầu tuyển dụng thỉnh thoảng');
        },
    },
    {
        name: 'Pro',
        price: 499_000,
        credits: 3,
        days: 7,
        get description() {
            return i18n.t('Cho đội ngũ đang phát triển');
        },
    },
    {
        name: 'Business',
        price: 1_499_000,
        credits: 12,
        days: 14,
        get description() {
            return i18n.t('Cho tuyển dụng số lượng lớn');
        },
    },
] as const;

export type Plan = (typeof PLANS)[number];

/** A prepaid term: one month at list price, twelve months at 20% off. */
export const quote = (price: number, months: 1 | 12): number => (months === 12 ? Math.floor((price * 12 * 8) / 10) : price);

export const money = (amount: number): string => `${amount.toLocaleString(document.documentElement.lang === 'en' ? 'en-GB' : 'vi-VN')}₫`;
