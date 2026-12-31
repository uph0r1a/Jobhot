import i18n from '../../i18n';
import { cx } from '../../lib/format';

const Skeleton = ({ className }: { className?: string }) => <div aria-hidden="true" className={cx('animate-pulse rounded-lg bg-sunken', className)} />;

export const JobCardSkeleton = () => (
    <div className="flex gap-3.5 rounded-card border border-line bg-surface p-4" role="presentation">
        <Skeleton className="size-11 rounded-xl" />
        <div className="flex-1 space-y-2.5">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-5 w-1/3" />
            <div className="flex gap-2">
                <Skeleton className="h-6 w-20 rounded-pill" />
                <Skeleton className="h-6 w-24 rounded-pill" />
            </div>
        </div>
    </div>
);

export const JobListSkeleton = ({ count = 4 }: { count?: number }) => (
    <div className="flex flex-col gap-3" role="status" aria-label={i18n.t('Đang tải việc làm')}>
        {Array.from({ length: count }, (_, index) => <JobCardSkeleton key={index} />)}
    </div>
);

export default Skeleton;
