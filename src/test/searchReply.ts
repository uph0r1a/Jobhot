import { toJob } from '../lib/jobs';
import { matchesPosted, matchesSalary, readPosted, readSalary } from '../lib/jobFilters';
import { readSort, sortJobs } from '../lib/jobSort';
import { matchesText } from '../lib/searchText';
import type { JobDto } from '../types/rest';

const FACETS = { type: 'workType', level: 'level', category: 'categoryName', mode: 'workMode', experience: 'experience', company: 'company' } as const;

/** Stands in for `GET /jobs/search` in page tests. The real rules are `JobSearchService.cs` (tested in .NET). */
export const searchReply = (items: JobDto[], query: URLSearchParams) => {
    const open = items.filter((item) => !item.status || item.status === 'active');
    const value = (name: string) => query.get(name) ?? '';
    const matched = open.filter((item) => {
        const job = toJob(item);
        return (
            Object.entries(FACETS).every(
                ([name, field]) =>
                    !value(name) ||
                    value(name)
                        .split('\u001f')
                        .includes(String(item[field] ?? '')),
            ) &&
            matchesSalary(job, readSalary(value('salary'))) &&
            matchesPosted(job, readPosted(value('posted'))) &&
            matchesText(value('keyword'), job.title, job.company, job.category_name, job.location, job.description, job.requirements, job.responsibilities, job.benefits) &&
            matchesText(value('location'), job.location)
        );
    });
    const byId = new Map(matched.map((item) => [item.id, item]));
    const sorted = sortJobs(matched.map(toJob), readSort(value('sort'))).map((job) => byId.get(Number(job.id)) as JobDto);
    const size = Number(value('pageSize')) || 10;
    const from = (Number(value('page') || 1) - 1) * size;
    const facets = Object.fromEntries(
        Object.entries(FACETS).map(([name, field]) => {
            const counts = new Map<string, number>();
            open.forEach((item) => item[field] && counts.set(String(item[field]), (counts.get(String(item[field])) ?? 0) + 1));
            return [name, [...counts].map(([text, count]) => ({ value: text, count }))];
        }),
    );
    return {
        items: sorted.slice(from, from + size),
        total: sorted.length,
        facets,
        words: open.flatMap((item) => [item.title, item.company, item.categoryName ?? '']).filter(Boolean),
        featuredIds: [],
    };
};
