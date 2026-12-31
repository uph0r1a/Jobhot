import type { Job } from '../types/api';
import { REST_URL } from './config';
import * as schemas from './apiSchemas';

/** Only reorder jobs already matched by the public API. Billing never controls visibility. */
export async function promote(jobs: Job[], signal?: AbortSignal): Promise<Job[]> {
    try {
        const timeout = AbortSignal.timeout(1800);
        const response = await fetch(`${REST_URL}/billing/featured`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
        if (!response.ok) return jobs;
        const ids = schemas.featuredJobIds.safeParse(await response.json());
        if (!ids.success) return jobs;
        const featured = new Set<number>(ids.data);
        return jobs.map((job) => ({ ...job, featured: featured.has(Number(job.id)) })).sort((a, b) => Number(b.featured) - Number(a.featured));
    } catch {
        return jobs;
    }
}
