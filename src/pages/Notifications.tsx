import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Button from '../components/ui/Button';
import Chip from '../components/ui/Chip';
import { JobListSkeleton } from '../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../components/ui/States';
import Pagination from '../components/dashboard/Pagination';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useRest } from '../hooks/useRest';
import { rest } from '../lib/api';
import { cx, formatDate } from '../lib/format';
import { describeNotification, notificationList, NOTIFICATIONS_CHANGED } from '../lib/notifications';

const PAGE_SIZE = 20;

const Notifications = () => {
    const { t } = useTranslation();
    useDocumentTitle(t('Thông báo'));
    const [page, setPage] = useState(1);
    const [failed, setFailed] = useState('');
    const { data, loading, error, reload } = useRest('/me/notifications', notificationList, { page, pageSize: PAGE_SIZE });

    const markRead = async (ids?: number[]) => {
        setFailed('');
        const result = await rest('/me/notifications/read', { method: 'POST', body: ids ? { ids } : {} });
        if (!result.ok) {
            setFailed(result.message || t('Chưa đánh dấu được. Vui lòng thử lại.'));
            return;
        }
        window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
        reload();
    };

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-6 md:pt-10">
            <h1 className="text-4xl md:text-5xl">{t('Thông báo')}</h1>

            <div className="mt-6 max-w-3xl">
                {data && !error && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <p className="tnum text-muted" role="status">
                            {data.unread > 0 ? t('{{count}} chưa đọc', { count: data.unread }) : t('Bạn đã đọc hết')}
                        </p>
                        {data.unread > 0 && (
                            <Button variant="secondary" size="sm" className="min-h-11" onClick={() => void markRead()}>
                                {t('Đánh dấu tất cả đã đọc')}
                            </Button>
                        )}
                    </div>
                )}
                {failed && (
                    <p role="alert" className="mb-3 font-semibold text-danger">
                        {failed}
                    </p>
                )}

                {error ? (
                    <ErrorState message={error} onRetry={reload} className="rounded-card border border-line bg-surface" />
                ) : !data || (loading && data.page !== page) ? (
                    <JobListSkeleton count={3} />
                ) : data.total === 0 ? (
                    <EmptyState icon={Bell} title={t('Chưa có thông báo')} className="rounded-card border border-line bg-surface">
                        {t('Cập nhật về đơn ứng tuyển và tin tuyển dụng sẽ hiện ở đây.')}
                    </EmptyState>
                ) : (
                    <ul className="flex flex-col gap-2">
                        {data.items.map((item) => {
                            const text = describeNotification(item);

                            return (
                                <li key={item.id} className="rounded-card border border-line bg-surface">
                                    <Link
                                        to={text.to}
                                        onClick={() => {
                                            if (!item.read) void markRead([item.id]);
                                        }}
                                        className="block rounded-card p-4 hover:bg-sunken focus-ring"
                                    >
                                        <span className="flex flex-wrap items-start justify-between gap-2">
                                            <span className={cx('break-words', item.read ? 'font-semibold' : 'font-bold')}>{text.title}</span>
                                            {!item.read && <Chip tone="sunken">{t('Mới')}</Chip>}
                                        </span>
                                        {text.body && <span className="mt-1 block break-words text-sm text-muted">{text.body}</span>}
                                        <span className="mt-2 block text-[13px] text-muted">{formatDate(item.createdAt)}</span>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                )}
                {data && !error && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />}
            </div>
        </div>
    );
};

export default Notifications;
