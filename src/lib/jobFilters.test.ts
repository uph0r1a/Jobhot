import { describe, expect, it } from 'vitest';
import { matchesPosted, matchesSalary, readPosted, readSalary } from './jobFilters';
import type { Job } from '../types/api';

const job = (fields: Partial<Job>) => ({ id: 1, title: 'x', company: 'y', ...fields }) as Job;

describe('job filters (NEW-75)', () => {
    it('matches a salary band by overlap, reading an open end as open', () => {
        const range = job({ salary_min: 15_000_000, salary_max: 25_000_000 });
        expect(['0-10', '10-20', '20-30', '30-50', '50-'].filter((band) => matchesSalary(range, readSalary(band)))).toEqual(['10-20', '20-30']);
        expect(matchesSalary(job({ salary_min: 40_000_000 }), '50-')).toBe(true);
        expect(matchesSalary(job({ salary_max: 8_000_000 }), '10-20')).toBe(false);
    });

    it('leaves out a posting with no VND number only while a band is chosen', () => {
        expect(matchesSalary(job({}), '10-20')).toBe(false);
        expect(matchesSalary(job({}), '')).toBe(true);
    });

    it('reads the server time as UTC and ignores unknown values', () => {
        const now = Date.parse('2026-12-24T12:00:00Z');
        expect(matchesPosted(job({ created_at: '2026-12-23T13:00:00' }), '1', now)).toBe(true);
        expect(matchesPosted(job({ created_at: '2026-12-23T11:00:00' }), '1', now)).toBe(false);
        expect(matchesPosted(job({}), '7', now)).toBe(false);
        expect(readPosted('9')).toBe('');
        expect(readSalary('1-2')).toBe('');
    });
});
