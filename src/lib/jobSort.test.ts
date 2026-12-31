import { describe, expect, it } from 'vitest';
import { readSort, sortJobs } from './jobSort';
import { toJob } from './jobs';
import type { Job } from '../types/api';

const job = (id: number, extra: Partial<Job> = {}): Job => ({ id, title: `Việc ${id}`, company: 'A', ...extra });
const ids = (jobs: Job[]) => jobs.map((item) => item.id);

describe('job search order (UI-08)', () => {
    const jobs = [job(1), job(2, { deadline: '2030-05-01', salary_value: 10 }), job(3, { deadline: '2030-01-01', salary_value: 30 }), job(4)];

    it('keeps the server order by default and for an unknown key', () => {
        expect(ids(sortJobs(jobs, readSort('nonsense')))).toEqual([1, 2, 3, 4]);
    });

    it('puts the nearest deadline or highest salary first, and unknowns last in their old order', () => {
        expect(ids(sortJobs(jobs, 'deadline'))).toEqual([3, 2, 1, 4]);
        expect(ids(sortJobs(jobs, 'salary'))).toEqual([3, 2, 1, 4]);
        expect(ids(jobs)).toEqual([1, 2, 3, 4]);
    });

    it('compares VND salaries only, by their upper end', () => {
        const base = { id: 1, title: 't', company: 'c' };
        expect(toJob({ ...base, salaryMin: 5, salaryMax: 9, salaryCurrency: 'VND' }).salary_value).toBe(9);
        expect(toJob({ ...base, salaryMin: 5, salaryMax: null, salaryCurrency: 'VND' }).salary_value).toBe(5);
        expect(toJob({ ...base, salaryMax: 9000, salaryCurrency: 'USD' }).salary_value).toBeUndefined();
    });
});
