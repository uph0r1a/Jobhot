import i18n from '../i18n';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Briefcase } from 'lucide-react';
import SearchBar from '../components/jobs/SearchBar';
import JobCard from '../components/jobs/JobCard';
import Chip from '../components/ui/Chip';
import Skeleton, { JobCardSkeleton } from '../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../components/ui/States';
import { EmployerCta } from '../components/layout/SiteFooter';
import FeaturedEmployers, { employersFrom, type Employer } from '../components/landing/FeaturedEmployers';
import HowItWorks from '../components/landing/HowItWorks';
import StatsStrip from '../components/landing/StatsStrip';
import Testimonials from '../components/landing/Testimonials';
import useSavedJobs from '../hooks/useSavedJobs';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { restAll } from '../lib/api';
import { useSession } from '../lib/auth';
import { cleanQuery, isPublicJob } from '../lib/format';
import { fetchRecommendedJobs } from '../lib/recommended';
import type { Category, Job } from '../types/api';
import { fetchLatestJobs } from '../lib/jobs';
import * as schemas from '../lib/apiSchemas';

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
    const [employers, setEmployers] = useState<Employer[]>([]);
    const [error, setError] = useState('');
    const [picked, setPicked] = useState(false);

    const load = useCallback(async () => {
        setError('');
        setJobs(null);
        setCategories(null);
        setEmployers([]);
        const [jobsResult, categoriesResult, recommended] = await Promise.all([
            fetchLatestJobs(6),
            restAll('/categories', schemas.category, { auth: false }),
            isSeeker ? fetchRecommendedJobs(3) : Promise.resolve(null),
        ]);

        if (jobsResult.ok) setEmployers(employersFrom(jobsResult.jobs.filter(isPublicJob)));

        // A signed-in seeker sees jobs picked for them; any failure (or an empty pick) falls back to the latest jobs.
        const useRecommended = recommended !== null && recommended.length > 0;
        setPicked(useRecommended);
        if (useRecommended) setJobs(recommended);
        else if (jobsResult.ok) setJobs(jobsResult.jobs.filter(isPublicJob).slice(0, 3));
        else {
            setJobs([]);
            setError(jobsResult.message || i18n.t('Không tải được việc làm.'));
        }

        const list: Category[] = (categoriesResult.data ?? []).map((c) => ({ label: c.name, icon: c.icon ?? undefined, count: c.jobCount }));
        // Only industries that have a public job: "đang tuyển nhiều" with "0 việc" rows is not a real statistic (BUG-34).
        setCategories(
            [...list]
                .filter((c) => c.count > 0)
                .sort((a, b) => b.count - a.count)
                .slice(0, 5),
        );
    }, [isSeeker]);

    useEffect(() => {
        void load();
    }, [load]);

    const search = () => {
        const params = new URLSearchParams();
        cleanQuery(keyword) && params.set('keyword', cleanQuery(keyword));
        cleanQuery(location) && params.set('location', cleanQuery(location));
        const query = params.toString();
        void navigate(query ? `/jobs?${query}` : '/jobs');
    };

    return (
        <>
            <section className="mx-auto grid max-w-wide items-center gap-6 px-5 pb-10 pt-9 md:px-12 md:py-12 lg:grid-cols-[1.15fr_1fr] lg:gap-8">
                <div>
                    <h1 className="mb-5 text-[40px] leading-[1.15] sm:text-5xl lg:text-[56px] xl:text-[68px]">
                        {i18n.t('Việc làm nóng hổi,')} <br />
                        <span className="text-ember-deep">{i18n.t('đang chờ bạn.')}</span>
                    </h1>
                    <p className="mb-7 max-w-[32rem] text-base leading-relaxed text-muted md:text-lg">
                        {i18n.t('Tìm công việc phù hợp với kỹ năng của bạn. Ứng tuyển và theo dõi hồ sơ ngay trên JobHot.')}
                    </p>

                    <SearchBar keyword={keyword} location={location} onKeywordChange={setKeyword} onLocationChange={setLocation} onSubmit={search} />

                    <div className="mt-5 flex flex-wrap items-center gap-2 text-sm text-muted">
                        <span>{i18n.t('Phổ biến:')}</span>
                        {POPULAR.map((term) => (
                            <Link key={term} to={`/jobs?keyword=${encodeURIComponent(term)}`} className="inline-flex min-h-11 items-center rounded-pill focus-ring">
                                <Chip tone="ember" className="hover:brightness-95">
                                    {term}
                                </Chip>
                            </Link>
                        ))}
                    </div>
                </div>

                {/* The focus ring is ink on the ember (cream would be 2.7:1 in the dark theme); the controls inside a white card keep the theme's own ring through --card-focus. */}
                <section aria-labelledby="latest-jobs" className="rounded-[28px] bg-ember p-4 text-on-ember [--card-focus:var(--color-focus)] sm:p-6">
                    <div className="[--color-focus:var(--color-on-ember)]">
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                            <h2 id="latest-jobs" className="font-sans text-sm font-bold tracking-normal">
                                {picked ? i18n.t('Gợi ý cho bạn') : i18n.t('Mới đăng gần đây')}
                            </h2>
                            <Link to="/jobs" className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-bold underline-offset-4 focus-ring hover:underline">
                                {i18n.t('Xem tất cả')} <ArrowRight className="size-4" aria-hidden="true" />
                            </Link>
                        </div>
                        {jobs === null ? (
                            <div className="grid gap-3" role="status" aria-label={i18n.t('Đang tải việc làm mới')}>
                                {[0, 1, 2].map((key) => (
                                    <JobCardSkeleton key={key} />
                                ))}
                            </div>
                        ) : error ? (
                            <div className="rounded-card bg-surface text-ink">
                                <ErrorState message={error} onRetry={load} />
                            </div>
                        ) : jobs.length === 0 ? (
                            <div className="rounded-card bg-surface text-ink">
                                <EmptyState icon={Briefcase} title={i18n.t('Chưa có tin tuyển dụng')}>
                                    {i18n.t('Quay lại sau nhé — việc làm mới sẽ xuất hiện ở đây.')}
                                </EmptyState>
                            </div>
                        ) : (
                            <div className="grid gap-3">
                                {jobs.map((job) => (
                                    <JobCard key={job.id} onEmber job={job} saved={isSaved(job.id)} onToggleSave={(item) => toggle(item.id)} />
                                ))}
                            </div>
                        )}
                    </div>
                </section>
            </section>

            <StatsStrip />

            {/* Hidden when no industry has a public job: an empty "hiring most" list says nothing (BUG-34). */}
            {(categories === null || categories.length > 0) && (
                <section aria-labelledby="top-industries" className="mx-auto max-w-wide px-5 pb-16 md:px-12 md:pb-[72px]">
                    <h2 id="top-industries" className="mb-2 text-[32px] md:text-4xl">
                        {i18n.t('Ngành đang tuyển nhiều')}
                    </h2>

                    {categories === null ? (
                        <div className="mt-4 space-y-4" role="status" aria-label={i18n.t('Đang tải ngành nghề')}>
                            {[0, 1, 2, 3, 4].map((key) => (
                                <Skeleton key={key} className="h-12" />
                            ))}
                        </div>
                    ) : (
                        <ul>
                            {categories.map((category) => (
                                <li key={category.label} className="border-b border-line">
                                    <Link to={`/jobs?category%5B%5D=${encodeURIComponent(category.label)}`} className="group flex items-baseline justify-between gap-4 py-5 focus-ring">
                                        <span className="font-display text-[22px] font-bold tracking-[-0.02em] group-hover:underline group-hover:decoration-ember group-hover:decoration-2 group-hover:underline-offset-4 md:text-[26px]">
                                            {category.label}
                                        </span>
                                        <span className="tnum flex shrink-0 items-center gap-1.5 text-sm text-muted">
                                            {category.count} {i18n.t('việc')} <ArrowRight className="size-4" aria-hidden="true" />
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            )}

            <FeaturedEmployers employers={employers} />

            <HowItWorks />

            <Testimonials />

            <EmployerCta />
        </>
    );
};

export default Landing;
