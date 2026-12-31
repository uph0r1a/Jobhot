import i18n from '../i18n';

const DAY_MS = 86_400_000;

/** FEAT-24: dates follow the page's language. */
const locale = (): string => (i18n.language === 'en' ? 'en-GB' : 'vi-VN');

/** Normalise user text to NFC before validating, storing or searching it (AGENTS.md / NEW-124). */
export const nfc = (value: unknown = ''): string => String(value).normalize('NFC');

export const cleanQuery = (value: unknown = ''): string => nfc(value).trim();

export const firstLetter = (name = ''): string => nfc(name).trim().charAt(0).toUpperCase() || '?';

export const initials = (name = ''): string => {
    const words = nfc(name).trim().split(/\s+/).filter(Boolean);
    return (words.slice(-2).map((word) => word.charAt(0)).join('') || 'U').toUpperCase();
};

type DateInput = string | null | undefined;

// API-03: the server stores instants in UTC and treats a deadline (a calendar date) as open through the end of that day in Vietnam (`Asia/Ho_Chi_Minh`, UTC+7,
// no daylight saving), exactly `Deadline >= today in Vietnam` (EfJobRepository). The browser's own time zone must not move that line, so the calendar below is
// computed from the clock and a fixed +7 offset, never from `new Date(local)`.
const VIETNAM_OFFSET_MS = 7 * 3_600_000;
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}/;

/** Today's calendar date in Vietnam as `YYYY-MM-DD`, whatever time zone the browser is in. */
export const vietnamToday = (now: number | Date = Date.now()): string => new Date(Number(now) + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);

const dayNumber = (calendarDate: string): number => {
    const [year = 0, month = 1, day = 1] = calendarDate.slice(0, 10).split('-').map(Number);
    return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
};

/** The calendar date of a deadline value (`YYYY-MM-DD`, optionally followed by a time that is ignored), or null when it is not one. */
const deadlineDate = (deadline: DateInput): string | null => {
    const value = String(deadline ?? '').trim();
    return CALENDAR_DATE.test(value) ? value.slice(0, 10) : null;
};

/** Days left counting today (Vietnam time): 1 on the deadline day itself until the day ends there, 0 once it has passed. null when there is no usable deadline. BUG-06: computed here, once. */
export const daysLeft = (deadline: DateInput, now: number | Date = Date.now()): number | null => {
    const date = deadlineDate(deadline);
    if (!date) return null;
    const diff = dayNumber(date) - dayNumber(vietnamToday(now));
    return diff < 0 ? 0 : diff + 1;
};

/** True once the deadline day is over in Vietnam: the same rule as the server's `Deadline >= today` that closes a job to applications. */
export const isExpired = (deadline: DateInput, now: number | Date = Date.now()): boolean => {
    const date = deadlineDate(deadline);
    return date !== null && date < vietnamToday(now);
};

/**
 * A posting as far as its deadline goes. `days_left` and `is_open` are the server's answers (BUG-16, NEW-107); records built without them fall back to
 * the device's clock.
 */
export interface Deadlined {
    deadline?: DateInput;
    days_left?: number | null | undefined;
    status?: string | undefined;
    is_open?: boolean | undefined;
}

/** Days left: the server's count when it sent one, so a wrong device clock changes nothing. */
export const jobDaysLeft = (job: Deadlined, now: number | Date = Date.now()): number | null => job.days_left ?? daysLeft(job.deadline, now);

/** True when applications are over: no days left, or an active posting the server already says is closed. */
export const isPastDeadline = (job: Deadlined, now: number | Date = Date.now()): boolean =>
    jobDaysLeft(job, now) === 0 || (job.is_open === false && isPublicJob(job));

/** "Còn n ngày" / "Hết hạn" / null without a deadline. */
export const deadlineLabel = (job: Deadlined, now: number | Date = Date.now()): string | null => {
    const days = jobDaysLeft(job, now);
    if (days === null) return null;
    if (isPastDeadline(job, now)) return i18n.t('Hết hạn');
    return days === 1 ? i18n.t('Còn 1 ngày') : i18n.t('Còn {{v0}} ngày', { v0: days });
};

const HAS_ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * An instant from an API timestamp. The API stores and returns UTC, and `2026-12-10T08:00:00` (or `2026-12-10 08:00:00`) carries no offset, which `new Date`
 * would read as the browser's local time: it is read as UTC here. A value with `Z` or an offset is taken as written. A bare date is midnight UTC.
 */
const toInstant = (value: string): Date => {
    const text = value.trim().replace(' ', 'T');
    if (CALENDAR_DATE.test(text) && text.length === 10) return new Date(`${text}T00:00:00Z`);
    return new Date(HAS_ZONE.test(text) ? text : `${text}Z`);
};

/** A job is "new" for 3 days after it was posted. */
export const isNewJob = (createdAt: DateInput, days = 3, now: number | Date = Date.now()): boolean => {
    if (!createdAt) return false;
    const created = toInstant(String(createdAt)).getTime();
    return !Number.isNaN(created) && Number(now) - created < days * DAY_MS && created <= Number(now);
};

/** NEW-32: every screen shows times in Vietnam's zone, whatever the viewer's. */
export const TIME_ZONE = 'Asia/Ho_Chi_Minh';

/** A date-only value is a calendar date and is shown as written; a timestamp is shown in Vietnam time. */
const isCalendarDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value.trim());

export const formatDate = (value: DateInput): string => {
    if (!value) return '—';
    const text = String(value);
    const date = toInstant(text);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString(locale(), { timeZone: isCalendarDate(text) ? 'UTC' : TIME_ZONE });
};

export const formatDateTime = (value: DateInput): string => {
    if (!value) return '—';
    const date = toInstant(String(value));
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short', timeZone: TIME_ZONE });
};

/** The day and month written in a calendar value such as a deadline; a time after the date is ignored, so the day never moves. */
export const formatShortDate = (value: DateInput): string => {
    if (!value) return '—';
    const date = toInstant(String(value).slice(0, 10));
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
};

export const toLines = (text: string | null | undefined): string[] => (text ? String(text).split('\n').map((line) => line.trim()).filter(Boolean) : []);

/** The API returns closed/pending jobs on public endpoints (SEC-05); never show them publicly. */
export const isPublicJob = (job: { status?: string }): boolean => !job.status || job.status === 'active';

export const cx = (...parts: Array<string | false | null | undefined>): string => parts.filter(Boolean).join(' ');
