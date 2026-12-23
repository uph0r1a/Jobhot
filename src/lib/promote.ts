import type { Job } from '../types/api';

/** Only reorder jobs already matched by the public API. Billing never controls visibility. */
export async function promote(jobs: Job[], signal?: AbortSignal): Promise<Job[]> {
    try {
        const timeout = AbortSignal.timeout(1800);
        const response = await fetch('/api/featured', { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
        if (!response.ok) return jobs;
        const ids: unknown = await response.json();
        if (!Array.isArray(ids) || !ids.every(Number.isSafeInteger)) return jobs;
        const featured = new Set<number>(ids);
        return jobs.map((job) => ({ ...job, featured: featured.has(Number(job.id)) })).sort((a, b) => Number(b.featured) - Number(a.featured));
    } catch {
        return jobs;
    }
}
