import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveSession } from './auth';
import { fetchRecommendedJobs } from './recommended';
import { toJob } from './jobs';
import { jobDto } from '../test/dto';

afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
});

const dto = jobDto({
    id: 7,
    title: 'Dev',
    company: 'ACME',
    workType: 'Toàn thời gian',
    level: 'Junior',
    categoryName: 'Marketing',
    createdAt: '2026-12-01T09:00:00',
    deadline: '2030-01-01',
    status: 'active',
});

describe('toJob', () => {
    it('maps the REST shape onto the card shape', () => {
        expect(toJob(dto)).toMatchObject({
            id: 7,
            title: 'Dev',
            company: 'ACME',
            work_type: 'Toàn thời gian',
            level: 'Junior',
            category_name: 'Marketing',
            created_at: '2026-12-01T09:00:00',
            deadline: '2030-01-01',
            status: 'active',
        });
    });

    it('turns missing optional fields into the values the cards expect', () => {
        const job = toJob(jobDto({ id: 1, title: 'x', company: 'y' }));
        expect(job.logo).toBeNull();
        expect(job.deadline).toBeNull();
        expect(job.salary).toBeUndefined();
    });
});

describe('fetchRecommendedJobs', () => {
    it('asks for the limit with the session cookie and returns converted jobs', async () => {
        saveSession({ role: 'user' });
        const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify([dto]), { status: 200, headers: { 'Content-Type': 'application/json' } })));
        vi.stubGlobal('fetch', fetchMock);

        const jobs = await fetchRecommendedJobs(3);

        expect(jobs?.map((j) => j.id)).toEqual([7]);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toContain('/me/recommended-jobs?limit=3');
        expect(init.credentials).toBe('include');
        expect(JSON.stringify(init.headers)).not.toContain('Authorization');
    });

    it('returns null on an error so the caller can fall back', async () => {
        saveSession({ role: 'user' });
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{"detail":"x"}', { status: 500 }))),
        );

        expect(await fetchRecommendedJobs(3)).toBeNull();
    });

    it('returns null when the body is not a list', async () => {
        saveSession({ role: 'user' });
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{"a":1}', { status: 200, headers: { 'Content-Type': 'application/json' } }))),
        );

        expect(await fetchRecommendedJobs(3)).toBeNull();
    });
});
