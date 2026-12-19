const DAY_MS = 86_400_000;

/** Normalise user text to NFC before validating, storing or searching it (AGENTS.md / NEW-124). */
export const nfc = (value: unknown = ''): string => String(value).normalize('NFC');

export const cleanQuery = (value: unknown = ''): string => nfc(value).trim();

export const firstLetter = (name = ''): string => nfc(name).trim().charAt(0).toUpperCase() || '?';

export const initials = (name = ''): string => {
    const words = nfc(name).trim().split(/\s+/).filter(Boolean);
    return (words.slice(-2).map((word) => word.charAt(0)).join('') || 'U').toUpperCase();
};

type DateInput = string | null | undefined;

const endOfDay = (deadline: string): Date => new Date(`${String(deadline).slice(0, 10)}T23:59:59`);

/** Whole days left until `deadline` (YYYY-MM-DD). null when there is no deadline. BUG-06: computed here, once. */
export const daysLeft = (deadline: DateInput): number | null => {
    if (!deadline) return null;
    const diff = endOfDay(deadline).getTime() - Date.now();
    return diff < 0 ? 0 : Math.ceil(diff / DAY_MS);
};

export const isExpired = (deadline: DateInput): boolean => Boolean(deadline) && endOfDay(String(deadline)) < new Date();

/** "Còn n ngày" / "Hết hạn" / null. */
export const deadlineLabel = (deadline: DateInput): string | null => {
    if (!deadline) return null;
    return isExpired(deadline) ? 'Hết hạn' : `Còn ${daysLeft(deadline)} ngày`;
};

/** A job is "new" for 3 days after it was posted. */
export const isNewJob = (createdAt: DateInput, days = 3): boolean => {
    if (!createdAt) return false;
    const created = new Date(String(createdAt).replace(' ', 'T'));
    return !Number.isNaN(created.getTime()) && Date.now() - created.getTime() < days * DAY_MS && created.getTime() <= Date.now();
};

export const formatDate = (value: DateInput): string => {
    if (!value) return '—';
    const date = new Date(String(value).replace(' ', 'T'));
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('vi-VN');
};

export const formatDateTime = (value: DateInput): string => {
    if (!value) return '—';
    const date = new Date(String(value).replace(' ', 'T'));
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
};

export const formatShortDate = (value: DateInput): string => {
    if (!value) return '—';
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
};

export const toLines = (text: string | null | undefined): string[] => (text ? String(text).split('\n').map((line) => line.trim()).filter(Boolean) : []);

/** The API returns closed/pending jobs on public endpoints (SEC-05); never show them publicly. */
export const isPublicJob = (job: { status?: string }): boolean => !job.status || job.status === 'active';

export const cx = (...parts: Array<string | false | null | undefined>): string => parts.filter(Boolean).join(' ');
