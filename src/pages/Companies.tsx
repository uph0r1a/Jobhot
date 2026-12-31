import i18n from '../i18n';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import Skeleton from '../components/ui/Skeleton';
import Pagination from '../components/ui/Pagination';
import { DenseInput } from '../components/ui/Field';
import { EmptyState, ErrorState } from '../components/ui/States';
import { FilterPills } from '../components/dashboard/kit';
import CompanyRows from '../components/companies/CompanyRows';
import CompanyJobs from '../components/companies/CompanyJobs';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useDebounced } from '../hooks/useDebounced';
import { useRest } from '../hooks/useRest';
import { useSession } from '../lib/auth';
import { cleanQuery } from '../lib/format';
import * as schemas from '../lib/apiSchemas';

const PAGE_SIZE = 20;

/** NEW-148: every company with an open listing, paged and searched on the server. */
const Directory = () => {
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(1);
    const term = useDebounced(cleanQuery(query));
    const list = useRest('/companies', schemas.paged(schemas.companySummary), { search: term || undefined, page, pageSize: PAGE_SIZE });

    return (
        <>
            <div className="max-w-md">
                <label htmlFor="company-filter" className="sr-only">
                    {i18n.t('Tìm công ty')}
                </label>
                <DenseInput
                    id="company-filter"
                    type="search"
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setPage(1);
                    }}
                    placeholder={i18n.t('Tìm công ty')}
                    className="h-12 text-base"
                />
            </div>

            <div className="mt-6">
                {list.error && !list.data ? (
                    <ErrorState message={list.error} onRetry={list.reload} />
                ) : !list.data ? (
                    <div className="space-y-4" role="status" aria-label={i18n.t('Đang tải công ty')}>
                        {[0, 1, 2, 3].map((key) => (
                            <Skeleton key={key} className="h-16" />
                        ))}
                    </div>
                ) : list.data.total === 0 ? (
                    <EmptyState icon={Building2} title={term ? i18n.t('Không tìm thấy công ty') : i18n.t('Chưa có công ty nào')}>
                        {term ? i18n.t('Thử một từ khoá khác.') : i18n.t('Công ty sẽ xuất hiện khi có tin tuyển dụng.')}
                    </EmptyState>
                ) : (
                    <>
                        <CompanyRows companies={list.data.items} />
                        <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />
                    </>
                )}
            </div>
        </>
    );
};

/** NEW-185: what a seeker follows, and the open jobs of those companies. Only the seeker sees it. */
const Following = () => {
    const [page, setPage] = useState(1);
    const followed = useRest('/me/followed-companies', schemas.companySummaries);

    if (followed.error && !followed.data) return <ErrorState message={followed.error} onRetry={followed.reload} />;
    if (!followed.data) return <Skeleton className="h-40" />;
    if (followed.data.length === 0)
        return (
            <EmptyState icon={Building2} title={i18n.t('Bạn chưa theo dõi công ty nào')}>
                {i18n.t('Mở trang của một công ty và bấm “Theo dõi”.')}
            </EmptyState>
        );

    return (
        <div className="grid items-start gap-8 lg:grid-cols-2">
            <section className="min-w-0">
                <h2 className="text-2xl">{i18n.t('Công ty đang theo dõi')}</h2>
                <CompanyRows companies={followed.data} />
            </section>
            <section className="min-w-0">
                <h2 className="mb-4 text-2xl">{i18n.t('Việc đang tuyển')}</h2>
                <CompanyJobs path="/me/followed-companies/jobs" page={page} onPage={setPage} empty={i18n.t('Các công ty bạn theo dõi hiện chưa có tin đang tuyển.')} />
            </section>
        </div>
    );
};

const Companies = () => {
    useDocumentTitle(i18n.t('Công ty'));
    const { isLoggedIn, role } = useSession();
    const [params, setParams] = useSearchParams();
    const seeker = isLoggedIn && role === 'user';
    const view = seeker && params.get('view') === 'following' ? 'following' : 'all';

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-6 md:pt-10">
            <h1 className="text-4xl md:text-5xl">{i18n.t('Công ty')}</h1>
            <p className="mt-3 max-w-xl text-base text-muted">{i18n.t('Các nhà tuyển dụng đang có tin tuyển dụng trên JobHot.')}</p>

            {seeker && (
                <div className="mt-6">
                    <FilterPills
                        label={i18n.t('Chế độ xem')}
                        value={view}
                        onChange={(value) => setParams(value === 'following' ? { view: 'following' } : {}, { replace: true })}
                        options={[
                            { value: 'all', label: i18n.t('Tất cả') },
                            { value: 'following', label: i18n.t('Đang theo dõi') },
                        ]}
                    />
                </div>
            )}

            <div className="mt-6">{view === 'following' ? <Following /> : <Directory />}</div>
        </div>
    );
};

export default Companies;
