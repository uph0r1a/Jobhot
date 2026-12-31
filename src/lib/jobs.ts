import { promote } from './promote';
import { rest, restAll } from './api';
import type { Job, JobStatus } from '../types/api';
import type { JobDto } from '../types/rest';
import * as schemas from './apiSchemas';
import * as z from 'zod/mini';

/** The cards and pages use the snake_case `Job`; this module is the one place the REST shapes are converted to it. */
export const toJob = (dto: Partial<JobDto> & Pick<JobDto, 'id' | 'title' | 'company'>): Job => ({
    id: dto.id,
    title: dto.title,
    company: dto.company,
    logo: dto.logo ?? null,
    location: dto.location,
    work_type: dto.workType,
    level: dto.level,
    salary: dto.salary ?? undefined,
    salary_value: !dto.salaryCurrency || dto.salaryCurrency === 'VND' ? (dto.salaryMax ?? dto.salaryMin ?? undefined) : undefined,
    salary_min: !dto.salaryCurrency || dto.salaryCurrency === 'VND' ? (dto.salaryMin ?? undefined) : undefined,
    salary_max: !dto.salaryCurrency || dto.salaryCurrency === 'VND' ? (dto.salaryMax ?? undefined) : undefined,
    deadline: dto.deadline ?? null,
    is_open: dto.isOpen,
    days_left: dto.daysLeft,
    status: dto.status as JobStatus | undefined,
    created_at: dto.createdAt ?? undefined,
    category_name: dto.categoryName ?? undefined,
    description: dto.description ?? undefined,
    requirements: dto.requirements ?? undefined,
    benefits: dto.benefits ?? undefined,
    responsibilities: dto.responsibilities ?? undefined,
    quantity: dto.quantity ?? null,
    requires_cv: dto.requiresCv,
    gender: dto.gender ?? undefined,
    experience: dto.experience ?? undefined,
    work_mode: dto.workMode ?? undefined,
    company_website: dto.companyInfo?.website ?? undefined,
    company_verified: dto.companyVerified,
    company_size: dto.companyInfo?.size ?? undefined,
    company_field: dto.companyInfo?.field ?? undefined,
    company_address: dto.companyInfo?.address ?? undefined,
    company_description: dto.companyInfo?.description ?? undefined,
});

/** The server's largest page (`JobQueryService.MaxPageSize`). */
const PAGE_SIZE = 50;
/** Stops a wrong `total` from looping for ever. */
const MAX_PAGES = 100;

/**
 * Every public job that matches. The pages filter, sort and group in the browser, so they need the whole set, and
 * `GET /api/v1/jobs` is paged: read it page by page (server-side paging in the UI is FEAT-07).
 */
export const fetchJobs = async (query: { keyword?: string; location?: string } = {}, signal?: AbortSignal): Promise<{ ok: boolean; jobs: Job[]; message: string | undefined }> => {
    const jobs: Job[] = [];

    for (let page = 1; page <= MAX_PAGES; page++) {
        const result = await rest('/jobs', { schema: schemas.paged(schemas.jobSummary), auth: false, signal, query: { ...query, page, pageSize: PAGE_SIZE } });
        if (!result.ok || !result.data) return { ok: false, jobs: [], message: result.message };

        jobs.push(...result.data.items.map(toJob));
        if (result.data.items.length === 0 || page * PAGE_SIZE >= result.data.total) break;
    }

    const ranked = import.meta.env.VITE_BILLING === 'true' ? await promote(jobs, signal) : jobs;
    return { ok: true, jobs: ranked, message: undefined };
};

const facet = z.array(z.object({ value: z.string(), count: z.int() }));
const searchSchema = z.object({
    items: z.array(schemas.jobSummary),
    total: z.int(),
    facets: z.object({ type: facet, level: facet, category: facet, mode: facet, experience: facet, company: facet }),
    words: z.array(z.string()),
    featuredIds: z.array(z.int()),
});
export type SearchFacets = z.infer<typeof searchSchema>['facets'];
export interface JobPage {
    jobs: Job[];
    total: number;
    facets: SearchFacets;
    words: string[];
}

/** FEAT-07: one page of the public search. The server filters, sorts and counts (`JobSearchService.cs`). Lists are joined with U+001F. */
export const searchJobs = async (query: Record<string, string>, page: number, pageSize: number, signal?: AbortSignal): Promise<{ data?: JobPage; message?: string | undefined }> => {
    const result = await rest('/jobs/search', { schema: searchSchema, auth: false, signal, query: { ...query, page, pageSize } });
    if (!result.ok || !result.data) return { message: result.message };
    const { items, featuredIds, ...rest_ } = result.data;
    const sponsored = import.meta.env.VITE_BILLING === 'true' ? new Set(featuredIds) : new Set<number>();
    return { data: { ...rest_, jobs: items.map((dto) => ({ ...toJob(dto), ...(sponsored.has(dto.id) ? { sponsored: true } : {}) })) } };
};

/**
 * The newest few public jobs, in ONE small request (UI-17). The landing page shows three cards; reading the whole set to throw most of it away would make its load time grow
 * with the number of jobs on the site.
 */
export const fetchLatestJobs = async (count: number): Promise<{ ok: boolean; jobs: Job[]; message: string | undefined }> => {
    const result = await rest('/jobs', { schema: schemas.paged(schemas.jobSummary), auth: false, query: { page: 1, pageSize: count } });
    if (!result.ok || !result.data) return { ok: false, jobs: [], message: result.message };
    return { ok: true, jobs: result.data.items.map(toJob), message: undefined };
};

export const fetchJob = async (id: string | number, signal?: AbortSignal) => {
    const result = await rest(`/jobs/${encodeURIComponent(id)}`, { schema: schemas.jobDetail, auth: false, signal });
    const job: Job | undefined = result.ok && result.data ? { ...toJob(result.data.job), related_jobs: result.data.relatedJobs.map((r) => ({ ...r, salary: r.salary ?? undefined })) } : undefined;

    return { job, status: result.status, message: result.message };
};

/** The rows of the saved-jobs page (the page that SHOWS them); `total` is every saved job, for the pager. */
export const SAVED_PAGE_SIZE = 20;

export const fetchSavedJobs = async (page = 1, list: number | null = null, pageSize = SAVED_PAGE_SIZE) => {
    const result = await rest('/me/saved-jobs', { schema: schemas.paged(schemas.savedJob), query: { page, pageSize, ...(list === null ? {} : { list }) } });
    const jobs: Job[] = (result.data?.items ?? []).map((saved) => ({ ...toJob({ ...saved, id: saved.jobId }), list_id: saved.listId ?? null }));

    return { ok: result.ok, jobs, total: result.data?.total ?? 0, message: result.message };
};

/** The id of every saved job, all pages (the hearts on the lists need them all, not one page). */
export const fetchAllSavedJobIds = async () => {
    const result = await restAll('/me/saved-jobs', schemas.savedJob);

    return { ok: result.ok, ids: (result.data ?? []).map((saved) => saved.jobId) };
};

export const setJobSaved = (id: number, saved: boolean) => rest(`/me/saved-jobs/${id}`, { method: saved ? 'PUT' : 'DELETE' });
