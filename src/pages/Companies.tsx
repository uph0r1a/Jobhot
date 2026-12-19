import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Building2 } from 'lucide-react';
import CompanyAvatar from '../components/ui/CompanyAvatar';
import Skeleton from '../components/ui/Skeleton';
import { DenseInput } from '../components/ui/Field';
import { EmptyState, ErrorState } from '../components/ui/States';
import useDocumentTitle from '../hooks/useDocumentTitle';
import type { Job } from '../types/api';
import { cleanQuery, isPublicJob } from '../lib/format';
import { fetchJobs } from '../lib/jobs';

/** Companies are derived from the open jobs (there is no companies endpoint yet). */
const Companies = () => {
    useDocumentTitle('Công ty');
    const [jobs, setJobs] = useState<Job[] | null>(null);
    const [error, setError] = useState('');
    const [query, setQuery] = useState('');
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let cancelled = false;
        setJobs(null);
        setError('');
        void fetchJobs().then((result) => {
            if (cancelled) return;
            if (result.ok) setJobs(result.jobs.filter(isPublicJob));
            else { setJobs([]); setError(result.message || 'Không tải được danh sách công ty.'); }
        });
        return () => { cancelled = true; };
    }, [attempt]);

    const companies = useMemo(() => {
        const map = new Map<string, { name: string; logo: string | null | undefined; count: number; places: Set<string> }>();
        (jobs ?? []).forEach((job) => {
            const entry = map.get(job.company) ?? { name: job.company, logo: job.logo, count: 0, places: new Set() };
            entry.count += 1;
            job.location && entry.places.add(job.location);
            map.set(job.company, entry);
        });
        const needle = cleanQuery(query).toLowerCase();
        return [...map.values()].filter((company) => !needle || company.name.normalize('NFC').toLowerCase().includes(needle)).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
    }, [jobs, query]);

    return (
        <div className="mx-auto max-w-[1200px] px-4 pb-16 pt-6 md:px-12 md:pt-10">
            <h1 className="text-4xl md:text-5xl">Công ty</h1>
            <p className="mt-3 max-w-xl text-base text-muted">Các nhà tuyển dụng đang có tin tuyển dụng trên JobHot.</p>

            <div className="mt-6 max-w-md">
                <label htmlFor="company-filter" className="sr-only">Tìm công ty</label>
                <DenseInput id="company-filter" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm công ty" className="h-12 text-base" />
            </div>

            <div className="mt-6">
                {jobs === null ? (
                    <div className="space-y-4" role="status" aria-label="Đang tải công ty">{[0, 1, 2, 3].map((key) => <Skeleton key={key} className="h-16" />)}</div>
                ) : error ? (
                    <ErrorState message={error} onRetry={() => setAttempt((value) => value + 1)} />
                ) : companies.length === 0 ? (
                    <EmptyState icon={Building2} title={query ? 'Không tìm thấy công ty' : 'Chưa có công ty nào'}>{query ? 'Thử một từ khoá khác.' : 'Công ty sẽ xuất hiện khi có tin tuyển dụng.'}</EmptyState>
                ) : (
                    <ul>
                        {companies.map((company) => (
                            <li key={company.name} className="border-b border-line">
                                <Link to={`/jobs?keyword=${encodeURIComponent(company.name)}`} className="group flex items-center gap-4 py-4 focus-ring">
                                    <CompanyAvatar name={company.name} logo={company.logo} />
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate font-display text-[22px] font-bold tracking-[-0.02em] group-hover:underline group-hover:decoration-ember group-hover:decoration-2 group-hover:underline-offset-4">{company.name}</p>
                                        {company.places.size > 0 && <p className="truncate text-sm text-muted">{[...company.places].join(' · ')}</p>}
                                    </div>
                                    <span className="tnum flex shrink-0 items-center gap-1.5 text-sm text-muted">{company.count} việc <ArrowRight className="size-4" aria-hidden="true" /></span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
};

export default Companies;
