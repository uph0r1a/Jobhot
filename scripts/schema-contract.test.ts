// TS-08: the response schemas of `src/lib/apiSchemas.ts` against the real HTTP layer. `backend/tests/run-e2e.sh` starts the in-memory harness and sets
// JOBHOT_CONTRACT_URL; without it (a plain `npm test`) every case is skipped. The lists are filled first, so a schema is never passed by an empty array.
import { beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/lib/apiSchemas';
import type { z } from '../src/lib/zod';

const BASE = process.env['JOBHOT_CONTRACT_URL'];

const call = async (method: string, path: string, token?: string, body?: unknown) => {
    const response = await fetch(`${BASE}/api/v1${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as any };
};

describe.skipIf(!BASE)('response schemas match the API', () => {
    const token: Record<string, string> = {};

    const matches = async (schema: z.ZodMiniType, path: string, who?: string, filled?: (body: any) => unknown[]) => {
        const { status, body } = await call('GET', path, who && token[who]);
        expect(status, path).toBe(200);
        const result = schema.safeParse(body);
        expect(result.success ? [] : result.error.issues, path).toEqual([]);
        if (filled) expect(filled(body).length, `${path} must not be empty`).toBeGreaterThan(0);
    };
    const items = (body: any) => body.items;
    const all = (body: any) => body;

    beforeAll(async () => {
        for (const [who, email, password] of [
            ['admin', 'admin@jobhot.test', 'Admin#12345'],
            ['employer', 'emp@jobhot.test', 'Employer#123'],
            ['seeker', 'seeker@jobhot.test', 'Seeker#12345'],
        ] as const) {
            const login = await call('POST', '/auth/login', undefined, { email, password });
            expect(s.login.safeParse(login.body).success, `login ${who}`).toBe(true);
            token[who] = login.body.accessToken;
        }
        await call('PUT', '/me/saved-jobs/1', token['seeker']);
        await call('POST', '/jobs/1/applications', token['seeker']);
        await call('POST', '/contact', undefined, { name: 'An', email: 'an@example.com', message: 'Xin chào' });
        await call('POST', '/ratings', undefined, { rating: 5 });
        const thread = (await call('GET', '/messages', token['seeker'])).body.items[0];
        if (thread) await call('POST', `/messages/${thread.id}`, token['employer'], { body: 'Chào bạn' });
    });

    it('public routes', async () => {
        await matches(s.siteStats, '/stats');
        await matches(s.paged(s.jobSummary), '/jobs', undefined, items);
        await matches(s.jobDetail, '/jobs/1');
        await matches(s.paged(s.category), '/categories', undefined, items);
        await matches(s.featuredJobIds, '/billing/featured');
    });

    it('job seeker routes', async () => {
        await matches(s.sessionUser, '/me', 'seeker');
        await matches(s.profile, '/me/profile', 'seeker');
        await matches(s.paged(s.savedJob), '/me/saved-jobs', 'seeker', items);
        await matches(s.paged(s.application), '/me/applications', 'seeker', items);
        await matches(s.jobState, '/me/jobs/1/state', 'seeker');
        await matches(s.jobs, '/me/recommended-jobs', 'seeker');
    });

    it('messages', async () => {
        await matches(s.paged(s.thread), '/messages', 'seeker', items);
        const thread = (await call('GET', '/messages', token['seeker'])).body.items[0];
        await matches(s.chatMessages, `/messages/${thread.id}`, 'seeker', all);
    });

    it('employer routes', async () => {
        await matches(s.companyProfile, '/employer/company', 'employer');
        await matches(s.employerSummary, '/employer/summary', 'employer');
        await matches(s.paged(s.employerJobSummary), '/employer/jobs', 'employer', items);
        const job = (await call('GET', '/employer/jobs', token['employer'])).body.items[0];
        await matches(s.employerJobDetail, `/employer/jobs/${job.id}`, 'employer');
        await matches(s.paged(s.applicant), '/employer/applications', 'employer', items);
        await matches(s.billingView, '/billing', 'employer');
    });

    it('administrator routes', async () => {
        await matches(s.adminStats, '/admin/stats', 'admin');
        await matches(s.adminAnalytics, '/admin/analytics', 'admin');
        await matches(s.paged(s.adminUser), '/admin/users', 'admin', items);
        await matches(s.paged(s.adminJob), '/admin/jobs', 'admin', items);
        await matches(s.paged(s.adminCategory), '/admin/categories', 'admin', items);
        await matches(s.paged(s.contactMessage), '/admin/messages', 'admin', items);
        await matches(s.paged(s.rating), '/admin/ratings', 'admin', items);
        await matches(s.ratingSummary, '/admin/ratings/summary', 'admin');
        // Changing a user writes the audit row the next line reads.
        const user = (await call('GET', '/admin/users', token['admin'])).body.items[0];
        await call('PATCH', `/admin/users/${user.id}`, token['admin'], { fullName: `${user.fullName} B` });
        await matches(s.paged(s.auditEntry), '/admin/audit-log', 'admin', items);
    });
});
