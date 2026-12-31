import { afterEach, describe, expect, it, vi } from 'vitest';
import { jobDto } from '../test/dto';
import { mockFetch } from '../test/fetchMock';
import { sortJobs } from './jobSort';
import { fetchJobs } from './jobs';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

describe('sponsored ranking across result pages (FEAT-20)', () => {
    it('moves a sponsored job from the third API page to the top, and keeps it there in the default order', async () => {
        vi.stubEnv('VITE_BILLING', 'true');
        const asked: number[] = [];
        mockFetch({
            'GET /api/v1/jobs': (request) => {
                const page = Number(request.query.get('page'));
                asked.push(page);
                const items = Array.from({ length: page < 3 ? 50 : 25 }, (_, index) => jobDto({ id: (page - 1) * 50 + index + 1 }));
                return { body: { items, page, pageSize: 50, total: 125 } };
            },
            'GET /api/v1/billing/featured': { body: [125] },
        });

        const { jobs } = await fetchJobs();

        expect(asked).toEqual([1, 2, 3]);
        expect(jobs).toHaveLength(125);
        expect(jobs.slice(0, 2).map((job) => [job.id, job.featured])).toEqual([
            [125, true],
            [1, false],
        ]);
        expect(sortJobs(jobs, '')[0]?.id).toBe(125);
    });
});
