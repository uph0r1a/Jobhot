import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanQuery, cx, daysLeft, deadlineLabel, formatDate, formatDateTime, formatShortDate, isExpired, isNewJob, nfc, toLines, vietnamToday, isPastDeadline, jobDaysLeft } from './format';

// The browser project has no Node types; the tests change the time zone through the Node process they run in.
declare const process: { env: Record<string, string | undefined> };

describe('format helpers', () => {
    it('normalises Vietnamese text to NFC so decomposed input matches stored text', () => {
        const decomposed = 'Nguye\u0302\u0303n';
        expect(nfc(decomposed)).toBe('Nguy\u1EC5n');
        expect(cleanQuery(`  ${decomposed} `)).toBe('Nguy\u1EC5n');
    });

    it('splits multi-line text into trimmed, non-empty lines', () => {
        expect(toLines(' a \n\n b\n')).toEqual(['a', 'b']);
        expect(toLines(null)).toEqual([]);
    });

    it('joins class names and drops falsy parts', () => {
        expect(cx('a', false, null, undefined, 'b')).toBe('a b');
    });

    it('formats a date and falls back to a dash for nothing', () => {
        expect(formatDate('2026-12-03')).toMatch(/2026/);
        expect(formatDate(null)).toBe('—');
    });
});

// API-03: the server stores UTC and closes a job at the end of its deadline day in Vietnam (UTC+7, no daylight saving). Whatever time zone the browser is in must give the same answers.
const ZONES: Array<[zone: string, offsetMinutes: number]> = [
    ['UTC', 0],
    ['Asia/Ho_Chi_Minh', -420],
    ['America/Los_Angeles', 480],
    ['Pacific/Auckland', -780],
    ['Pacific/Kiritimati', -840],
];

const at = (iso: string): number => Date.parse(iso);

describe.each(ZONES)('deadlines and timestamps in a browser set to %s', (zone, offsetMinutes) => {
    const previous = process.env.TZ;

    beforeAll(() => {
        process.env.TZ = zone;
    });
    afterAll(() => {
        if (previous === undefined) delete process.env.TZ;
        else process.env.TZ = previous;
    });

    it('really runs in that zone (otherwise the other checks here prove nothing)', () => {
        expect(new Date(Date.UTC(2026, 11, 21, 12)).getTimezoneOffset()).toBe(offsetMinutes);
    });

    it('is open until the last second of the deadline day in Vietnam and expired from midnight there', () => {
        // 21 December: 16:59:59 UTC is 23:59:59 in Vietnam, 17:00:00 UTC is 00:00:00 on the 22nd, 18:00 UTC is the reproduced bug.
        expect(isExpired('2026-12-21', at('2026-12-21T16:59:59Z'))).toBe(false);
        expect(isExpired('2026-12-21', at('2026-12-21T17:00:00Z'))).toBe(true);
        expect(isExpired('2026-12-21', at('2026-12-21T18:00:00Z'))).toBe(true);
        expect(isExpired('2026-12-21', at('2026-12-20T17:00:00Z'))).toBe(false);
        expect(isExpired('2026-12-21', at('2026-12-01T00:00:00Z'))).toBe(false);
    });

    it('counts days by the Vietnam calendar and says 0 only after the deadline day is over there', () => {
        expect(daysLeft('2026-12-21', at('2026-12-20T16:59:59Z'))).toBe(2);
        expect(daysLeft('2026-12-21', at('2026-12-20T17:00:00Z'))).toBe(1); // 00:00 on the deadline day in Vietnam
        expect(daysLeft('2026-12-21', at('2026-12-21T16:59:59Z'))).toBe(1);
        expect(daysLeft('2026-12-21', at('2026-12-21T17:00:00Z'))).toBe(0);
        expect(daysLeft('2026-12-31', at('2026-12-21T05:00:00Z'))).toBe(11);
    });

    it('labels a deadline from the same rule', () => {
        expect(deadlineLabel({ deadline: '2026-12-21' }, at('2026-12-21T16:59:59Z'))).toBe('Còn 1 ngày');
        expect(deadlineLabel({ deadline: '2026-12-21' }, at('2026-12-21T18:00:00Z'))).toBe('Hết hạn');
    });

    it('takes today from Vietnam, not from the browser', () => {
        expect(vietnamToday(at('2026-12-21T16:59:59Z'))).toBe('2026-12-21');
        expect(vietnamToday(at('2026-12-21T17:00:00Z'))).toBe('2026-12-22');
    });

    it('shows a date-only value as written, never a day earlier or later', () => {
        expect(formatDate('2026-12-21')).toBe('21/12/2026');
        const short = new Date('2026-12-21T00:00:00Z').toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
        expect(short).toMatch(/^21\D12$/);
        expect(formatShortDate('2026-12-21')).toBe(short);
        expect(formatShortDate('2026-12-21T23:59:59')).toBe(short);
    });

    it('reads a timestamp without an offset as UTC and shows it in Vietnam time, whatever the browser zone', () => {
        // 2026-12-21 23:30 UTC is 06:30 on the 22nd in Vietnam and 15:30 on the 21st in Los Angeles.
        const expectedLocalDay = new Date(at('2026-12-21T23:30:00Z')).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
        expect(formatDate('2026-12-21T23:30:00')).toBe(expectedLocalDay);
        expect(formatDate('2026-12-21 23:30:00')).toBe(expectedLocalDay);
        expect(formatDate('2026-12-21T23:30:00Z')).toBe(expectedLocalDay);
        expect(formatDate('2026-12-22T06:30:00+07:00')).toBe(expectedLocalDay);
        expect(formatDateTime('2026-12-21 23:30:00')).toBe(new Date(at('2026-12-21T23:30:00Z')).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }));
    });

    it('decides "new" from the instant, so the zone does not change it', () => {
        const created = '2026-12-20 10:00:00'; // UTC
        expect(isNewJob(created, 3, at('2026-12-20T09:59:59Z'))).toBe(false); // not posted yet
        expect(isNewJob(created, 3, at('2026-12-20T10:00:00Z'))).toBe(true);
        expect(isNewJob(created, 3, at('2026-12-23T09:59:59Z'))).toBe(true);
        expect(isNewJob(created, 3, at('2026-12-23T10:00:00Z'))).toBe(false);
        expect(isNewJob('2026-12-20T17:00:00+07:00', 3, at('2026-12-20T10:00:00Z'))).toBe(true);
    });
});

describe('deadline edge cases', () => {
    it('has nothing to say without a usable deadline', () => {
        for (const value of [null, undefined, '', 'soon']) {
            expect(daysLeft(value)).toBeNull();
            expect(deadlineLabel({ deadline: value })).toBeNull();
            expect(isExpired(value)).toBe(false);
        }
    });

    it('ignores a time that follows the date', () => {
        expect(isExpired('2026-12-21 08:00:00', at('2026-12-21T16:59:59Z'))).toBe(false);
        expect(isExpired('2026-12-21T08:00:00', at('2026-12-21T17:00:00Z'))).toBe(true);
    });

    it('the old browser-local construction is what failed: in UTC it called the deadline open at 18:00 UTC', () => {
        const previous = process.env.TZ;
        process.env.TZ = 'UTC';
        try {
            const naive = (deadline: string, now: number) => new Date(`${deadline}T23:59:59`) < new Date(now);
            expect(naive('2026-12-21', at('2026-12-21T18:00:00Z'))).toBe(false); // wrong: it is already the 22nd in Vietnam
            expect(isExpired('2026-12-21', at('2026-12-21T18:00:00Z'))).toBe(true);
        } finally {
            if (previous === undefined) delete process.env.TZ;
            else process.env.TZ = previous;
        }
    });
});

// BUG-16: one definition. The server's count wins, and the fallback is the end of the day in Vietnam, whatever the device's zone.
describe('days left as the server counted them (BUG-16)', () => {
    const longGone = new Date('2030-01-01T00:00:00Z');

    it('uses the server count even when the device clock is far off', () => {
        const job = { deadline: '2026-12-21', days_left: 3, status: 'active', is_open: true };
        expect(jobDaysLeft(job, longGone)).toBe(3);
        expect(isPastDeadline(job, longGone)).toBe(false);
        expect(deadlineLabel(job, longGone)).toBe('Còn 3 ngày');
    });

    it('is past when the server says no days are left', () => {
        const job = { deadline: '2099-12-31', days_left: 0 };
        expect(isPastDeadline(job)).toBe(true);
        expect(deadlineLabel(job)).toBe('Hết hạn');
    });

    it('counts with the Vietnam calendar when there is no server count', () => {
        // 16:59 UTC is 23:59 in Vietnam on the deadline day; one minute later the day is over.
        const job = { deadline: '2026-12-21', days_left: null };
        expect(jobDaysLeft(job, new Date('2026-12-21T16:59:00Z'))).toBe(1);
        expect(jobDaysLeft(job, new Date('2026-12-21T17:00:00Z'))).toBe(0);
    });
});
