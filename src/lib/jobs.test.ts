import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJob, fetchJobs, fetchLatestJobs, fetchSavedJobs, setJobSaved } from './jobs';
import { saveSession } from './auth';
import { mockFetch, problem } from '../test/fetchMock';

afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
});

const dto = (id: number) => ({ id, title: `Job ${id}`, company: 'ACME', workType: 'Full-time', companyInfo: { website: 'https://a.vn', size: '10', field: null, address: null, description: null } });

describe('fetchJobs', () => {
    it('reads every page, sends the search and no token', async () => {
        saveSession({ token: 't', role: 'user' });
        const calls = mockFetch({
            'GET /api/v1/jobs': ({ query }) => {
                const page = Number(query.get('page'));
                return { body: { items: page === 1 ? Array.from({ length: 100 }, (_, i) => dto(i + 1)) : [dto(101)], page, pageSize: 100, total: 101 } };
            },
        });

        const result = await fetchJobs({ keyword: 'dev', location: '' });

        expect(result.ok).toBe(true);
        expect(result.jobs).toHaveLength(101);
        expect(result.jobs[0]).toMatchObject({ work_type: 'Full-time', company_website: 'https://a.vn', company_size: '10' });
        expect(calls.map((c) => c.query.get('page'))).toEqual(['1', '2']);
        expect(calls[0]!.query.get('keyword')).toBe('dev');
        expect(calls[0]!.query.has('location')).toBe(false);
        expect(calls[0]!.headers.has('Authorization')).toBe(false);
    });

    it('reports a failure instead of a partial list', async () => {
        mockFetch({ 'GET /api/v1/jobs': problem(500, 'hỏng', 'x') });
        expect(await fetchJobs()).toEqual({ ok: false, jobs: [], message: 'hỏng' });
    });
});

describe('fetchLatestJobs', () => {
    it('makes one request for a small page, without a token', async () => {
        saveSession({ token: 't', role: 'user' });
        const calls = mockFetch({ 'GET /api/v1/jobs': () => ({ body: { items: [dto(1), dto(2), dto(3)], page: 1, pageSize: 6, total: 500 } }) });

        const result = await fetchLatestJobs(6);

        expect(result.ok).toBe(true);
        expect(result.jobs.map((j) => j.id)).toEqual([1, 2, 3]);
        expect(calls).toHaveLength(1);
        expect(calls[0]!.query.get('pageSize')).toBe('6');
        expect(calls[0]!.headers.has('Authorization')).toBe(false);
    });

    it('reports a failure', async () => {
        mockFetch({ 'GET /api/v1/jobs': problem(500, 'hỏng', 'x') });
        expect(await fetchLatestJobs(3)).toEqual({ ok: false, jobs: [], message: 'hỏng' });
    });
});

describe('single job and saved jobs', () => {
    it('puts the related jobs on the job', async () => {
        mockFetch({ 'GET /api/v1/jobs/5': { body: { job: dto(5), relatedJobs: [{ id: 6, title: 'B', company: 'C', salary: null, location: 'HN' }] } } });
        const { job } = await fetchJob('5');
        expect(job?.related_jobs?.map((r) => r.id)).toEqual([6]);
    });

    it('maps saved rows by job id and saves with PUT / DELETE', async () => {
        saveSession({ token: 't', role: 'user' });
        const calls = mockFetch({
            'GET /api/v1/me/saved-jobs': { body: [{ jobId: 9, savedAt: null, title: 'S', company: 'C' }] },
            'PUT /api/v1/me/saved-jobs/9': { status: 204 },
            'DELETE /api/v1/me/saved-jobs/9': { status: 204 },
        });

        expect((await fetchSavedJobs()).jobs[0]?.id).toBe(9);
        expect((await setJobSaved(9, true)).ok).toBe(true);
        expect((await setJobSaved(9, false)).ok).toBe(true);
        expect(calls.map((c) => c.method)).toEqual(['GET', 'PUT', 'DELETE']);
    });
});
