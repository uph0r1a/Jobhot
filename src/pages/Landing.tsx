import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Briefcase } from 'lucide-react';
import SearchBar from '../components/jobs/SearchBar';
import JobCard from '../components/jobs/JobCard';
import Chip from '../components/ui/Chip';
import Skeleton, { JobCardSkeleton } from '../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../components/ui/States';
import { EmployerCta } from '../components/layout/SiteFooter';
import useSavedJobs from '../hooks/useSavedJobs';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { useSession } from '../lib/auth';
import { cleanQuery, isPublicJob } from '../lib/format';
import { fetchRecommendedJobs } from '../lib/recommended';
import type { Category, Job } from '../types/api';
import { fetchLatestJobs } from '../lib/jobs';
import type { CategoryDto } from '../types/rest';

const POPULAR = ['Frontend', 'Kế toán', 'Marketing', 'Từ xa'];

const Landing = () => {
    useDocumentTitle();
    const navigate = useNavigate();
    const { toggle, isSaved } = useSavedJobs();
    const session = useSession();
    const isSeeker = session.isLoggedIn && session.role === 'user';
    const [keyword, setKeyword] = useState('');
    const [location, setLocation] = useState('');
    const [jobs, setJobs] = useState<Job[] | null>(null);
    const [categories, setCategories] = useState<Category[] | null>(null);
    const [error, setError] = useState('');
    const [picked, setPicked] = useState(false);

    const load = useCallback(async () => {
        setError('');
        setJobs(null);
        setCategories(null);
        const [jobsResult, categoriesResult, recommended] = await Promise.all([
            fetchLatestJobs(6),
            rest<CategoryDto[]>('/categories', { auth: false }),
            isSeeker ? fetchRecommendedJobs(3) : Promise.resolve(null),
        ]);

        // A signed-in seeker sees jobs picked for them; any failure (or an empty pick) falls back to the latest jobs.
        const useRecommended = recommended !== null && recommended.length > 0;
        setPicked(useRecommended);
        if (useRecommended) setJobs(recommended);
        else if (jobsResult.ok) setJobs(jobsResult.jobs.filter(isPublicJob).slice(0, 3));
        else { setJobs([]); setError(jobsResult.message || 'Không tải được việc làm.'); }

        const list: Category[] = (categoriesResult.data ?? []).map((c) => ({ label: c.name, icon: c.icon ?? undefined, count: c.jobCount }));
        setCategories([...list].sort((a, b) => b.count - a.count).slice(0, 5));
    }, [isSeeker]);

    useEffect(() => { void load(); }, [load]);

    const search = () => {
        const params = new URLSearchParams();
        cleanQuery(keyword) && params.set('keyword', cleanQuery(keyword));
        cleanQuery(location) && params.set('location', cleanQuery(location));
        const query = params.toString();
        void navigate(query ? `/jobs?${query}` : '/jobs');
    };

    return (
        <>
            <section className="mx-auto grid max-w-[1200px] items-center gap-10 px-4 pb-14 pt-10 md:px-12 md:pb-16 md:pt-14 lg:grid-cols-[1.1fr_1fr] lg:gap-14">
                <div>
                    <h1 className="mb-5 text-[40px] leading-[1.15] sm:text-5xl lg:text-[64px]">
                        Việc làm nóng hổi, <span className="text-ember-deep">đang chờ bạn.</span>
                    </h1>
                    <p className="mb-8 max-w-[30rem] text-base leading-relaxed text-muted md:text-lg">
                        Tìm theo vị trí, kỹ năng hay địa điểm. Nộp hồ sơ nhanh và theo dõi trạng thái ngay trong tài khoản.
                    </p>

                    <SearchBar keyword={keyword} location={location} onKeywordChange={setKeyword} onLocationChange={setLocation} onSubmit={search} />

                    <div className="mt-5 flex flex-wrap items-center gap-2 text-sm text-muted">
                        <span>Phổ biến:</span>
                        {POPULAR.map((term) => (
                            <Link key={term} to={`/jobs?keyword=${encodeURIComponent(term)}`} className="inline-flex min-h-11 items-center rounded-pill focus-ring">
                                <Chip tone="ember" className="hover:brightness-95">{term}</Chip>
                            </Link>
                        ))}
                    </div>
                </div>

                <section aria-labelledby="latest-jobs" className="rounded-[32px] bg-ember p-5 sm:p-7">
                    <h2 id="latest-jobs" className="mb-3.5 font-sans text-sm font-bold tracking-normal text-on-ember">{picked ? 'Gợi ý cho bạn' : 'Mới đăng gần đây'}</h2>

                    {jobs === null ? (
                        <div className="flex flex-col gap-3.5" role="status" aria-label="Đang tải việc làm mới">
                            {[0, 1, 2].map((key) => <JobCardSkeleton key={key} />)}
                        </div>
                    ) : error ? (
                        <div className="rounded-card bg-surface"><ErrorState message={error} onRetry={load} /></div>
                    ) : jobs.length === 0 ? (
                        <div className="rounded-card bg-surface"><EmptyState icon={Briefcase} title="Chưa có tin tuyển dụng">Quay lại sau nhé — việc làm mới sẽ xuất hiện ở đây.</EmptyState></div>
                    ) : (
                        <div className="flex flex-col gap-3.5">
                            {jobs.map((job) => <JobCard key={job.id} job={job} saved={isSaved(job.id)} onToggleSave={(item) => toggle(item.id)} />)}
                        </div>
                    )}
                </section>
            </section>

            <section aria-labelledby="top-industries" className="mx-auto max-w-[1200px] px-4 pb-16 md:px-12 md:pb-[72px]">
                <h2 id="top-industries" className="mb-2 text-[32px] md:text-4xl">Ngành đang tuyển nhiều</h2>

                {categories === null ? (
                    <div className="mt-4 space-y-4" role="status" aria-label="Đang tải ngành nghề">
                        {[0, 1, 2, 3, 4].map((key) => <Skeleton key={key} className="h-12" />)}
                    </div>
                ) : categories.length === 0 ? (
                    <p className="py-6 text-muted">Chưa có ngành nghề nào.</p>
                ) : (
                    <ul>
                        {categories.map((category) => (
                            <li key={category.label} className="border-b border-line">
                                <Link to={`/jobs?category=${encodeURIComponent(category.label)}`} className="group flex items-baseline justify-between gap-4 py-5 focus-ring">
                                    <span className="font-display text-[22px] font-bold tracking-[-0.02em] group-hover:underline group-hover:decoration-ember group-hover:decoration-2 group-hover:underline-offset-4 md:text-[26px]">{category.label}</span>
                                    <span className="tnum flex shrink-0 items-center gap-1.5 text-sm text-muted">
                                        {category.count} việc <ArrowRight className="size-4" aria-hidden="true" />
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <EmployerCta />
        </>
    );
};

export default Landing;
