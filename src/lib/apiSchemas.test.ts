import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '../test/fetchMock';
import { rest } from './api';
import * as schemas from './apiSchemas';
import { reportError } from './errorReporting';

vi.mock('./errorReporting', () => ({ reportError: vi.fn() }));

afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

const state = { applied: true, saved: false };

describe('response validation (TS-08)', () => {
    it('returns a body that fits, without the fields the schema does not know', async () => {
        mockFetch({ 'GET /api/v1/me/jobs/7/state': { body: { ...state, addedLater: 1 } } });

        const result = await rest('/me/jobs/7/state', { schema: schemas.jobState });

        expect(result).toMatchObject({ ok: true, data: state });
        expect(result.data).not.toHaveProperty('addedLater');
    });

    it('fails a body that does not fit, and reports the route and field but no value or id', async () => {
        mockFetch({ 'GET /api/v1/me/jobs/7/state': { body: { applied: 'secret@example.com', saved: false } } });

        const result = await rest('/me/jobs/7/state', { schema: schemas.jobState });

        expect(result).toMatchObject({ ok: false, data: undefined, code: 'response.invalid', message: 'Phản hồi không hợp lệ.', status: 200 });
        expect(vi.mocked(reportError).mock.calls[0]?.[0]).toEqual(new Error('invalid response: GET /me/jobs/:id/state at applied'));
    });

    it('gives the same page schema for the same item, so useRest does not re-fetch on every render', () => {
        expect(schemas.paged(schemas.job)).toBe(schemas.paged(schemas.job));
    });
});
