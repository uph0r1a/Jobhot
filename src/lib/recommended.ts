import { rest } from './api';
import { toJob } from './jobs';
import type { Job } from '../types/api';
import * as schemas from './apiSchemas';

/**
 * Jobs picked for the signed-in seeker (their industry first, never one already applied to), or `null` when the call fails
 * for any reason: callers then show the ordinary latest jobs, so the home page never ends up empty because of this call.
 */
export const fetchRecommendedJobs = async (limit: number, signal?: AbortSignal): Promise<Job[] | null> => {
    const result = await rest('/me/recommended-jobs', { schema: schemas.jobs, query: { limit }, signal });
    return result.ok && Array.isArray(result.data) ? result.data.map(toJob) : null;
};
