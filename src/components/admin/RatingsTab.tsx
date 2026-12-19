import { useState } from 'react';
import { Star } from 'lucide-react';
import { PageHead, Panel, FilterPills, BarRow } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useRest } from '../../hooks/useRest';
import type { Paged } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { Rating, RatingSummary } from '../../types/rest';
import { ADMIN_PAGE_SIZE } from './constants';

const Stars = ({ value }: { value: number }) => (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${value} trên 5 sao`}>
        {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={n <= value ? 'size-4 fill-current text-ember' : 'size-4 text-line'} aria-hidden="true" />
        ))}
    </span>
);

/** Read-only view of the ratings visitors left for the site: summary, distribution and the individual comments. */
const RatingsTab = () => {
    const [stars, setStars] = useState('all');
    const [page, setPage] = useState(1);

    const summary = useRest<RatingSummary>('/admin/ratings/summary');
    const list = useRest<Paged<Rating>>('/admin/ratings', { rating: stars === 'all' ? undefined : stars, page, pageSize: ADMIN_PAGE_SIZE });
    const ratings = list.data?.items ?? [];
    const max = Math.max(...(summary.data?.distribution ?? [0]), 1);

    return (
        <>
            <PageHead title="Đánh giá của khách truy cập" sub={summary.data ? `${summary.data.count} đánh giá` : undefined} />

            {summary.error && !summary.data ? (
                <ErrorState message={summary.error} onRetry={summary.reload} className="mb-6 rounded-card border border-line bg-surface" />
            ) : summary.data ? (
                <div className="mb-6 grid gap-4 md:grid-cols-[220px_1fr]">
                    <Panel title="Điểm trung bình">
                        <p className="tnum font-display text-5xl font-bold" aria-label={`Điểm trung bình ${summary.data.average.toFixed(1)} trên 5`}>
                            {summary.data.count === 0 ? '—' : summary.data.average.toFixed(1)}
                        </p>
                        <p className="mt-1 text-sm text-muted">trên 5 sao</p>
                    </Panel>
                    <Panel title="Phân bố theo số sao">
                        {[5, 4, 3, 2, 1].map((n) => (
                            <BarRow key={n} label={`${n} sao`} value={summary.data?.distribution[n - 1] ?? 0} max={max} />
                        ))}
                    </Panel>
                </div>
            ) : (
                <Skeleton className="mb-6 h-40" />
            )}

            <div className="mb-4">
                <FilterPills
                    label="Lọc theo số sao"
                    value={stars}
                    onChange={(value) => {
                        setStars(value);
                        setPage(1);
                    }}
                    options={[{ value: 'all', label: 'Tất cả' }, ...[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} sao` }))]}
                />
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label="Đang tải">
                    <Skeleton className="h-16" />
                    <Skeleton className="h-16" />
                </div>
            ) : ratings.length === 0 ? (
                <EmptyState icon={Star} title="Chưa có đánh giá" className="rounded-card border border-line bg-surface">
                    {stars === 'all' ? 'Đánh giá của khách truy cập sẽ xuất hiện ở đây.' : 'Không có đánh giá nào ở mức sao này.'}
                </EmptyState>
            ) : (
                <ul className={list.loading ? 'flex flex-col gap-3 opacity-60' : 'flex flex-col gap-3'} aria-busy={list.loading}>
                    {ratings.map((rating) => (
                        <li key={rating.id} className="rounded-card border border-line bg-surface p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <Stars value={rating.rating} />
                                <time className="tnum text-xs text-muted" dateTime={rating.createdAt ?? undefined}>
                                    {formatDateTime(rating.createdAt)}
                                </time>
                            </div>
                            <p className={rating.comment ? 'reading mt-3 whitespace-pre-wrap text-[15px]' : 'mt-3 text-sm text-muted'}>{rating.comment || 'Không có nhận xét.'}</p>
                        </li>
                    ))}
                </ul>
            )}

            {list.data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}
        </>
    );
};

export default RatingsTab;
