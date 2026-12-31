// NEW-32: a time is shown in Vietnam's zone, whether or not the server's string names one.
import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from './format';

describe('Vietnam time (NEW-32)', () => {
    it('moves a late-evening UTC time to the next day', () => {
        for (const value of ['2026-12-10T18:30:00Z', '2026-12-10 18:30:00']) {
            expect(formatDate(value)).toBe('11/12/2026');
            expect(formatDateTime(value)).toContain('01:30');
        }
    });

    it('shows a calendar date as written', () => {
        expect(formatDate('2026-12-10')).toBe('10/12/2026');
    });
});
