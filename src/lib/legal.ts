// SEC-20 / GO-07: who runs the site and which version of the legal text a person accepted. Public, build-time values only (VER-04).

/** Must equal `LegalDocuments.Version` in backend/src/JobHot.Application/Common/LegalDocuments.cs (scripts/legal.test.mjs checks it). Change both when the text changes. */
export const LEGAL_VERSION = '2026-12-06';

/** Shown instead of a value that has not been set, so a missing operator detail is visible on the page, never silently blank. */
export const NOT_SET = '[chưa được cấu hình]';

const read = (value: string | undefined): string => {
    const trimmed = (value ?? '').trim();
    return trimmed === '' ? NOT_SET : trimmed;
};

export const operator = {
    name: read(import.meta.env.VITE_OPERATOR_NAME),
    address: read(import.meta.env.VITE_OPERATOR_ADDRESS),
    privacyEmail: read(import.meta.env.VITE_PRIVACY_EMAIL),
};

/** Date shown on both pages: the version, in Vietnamese order. */
export const LEGAL_DATE = LEGAL_VERSION.split('-').reverse().join('/');
