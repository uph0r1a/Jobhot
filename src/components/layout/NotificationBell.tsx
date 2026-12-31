import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useRest } from '../../hooks/useRest';
import { cx } from '../../lib/format';
import { notificationList, NOTIFICATIONS_CHANGED } from '../../lib/notifications';

/** The link to the notification centre, with the unread count. Asks again on each page change, on return to the tab and after a "mark read". */
const NotificationBell = ({ className }: { className?: string }) => {
    const { pathname } = useLocation();
    const { t } = useTranslation();
    const { data, reload } = useRest('/me/notifications', notificationList, { pageSize: 1 });
    const unread = data?.unread ?? 0;

    useEffect(() => {
        reload();
    }, [pathname, reload]);

    useEffect(() => {
        window.addEventListener('focus', reload);
        window.addEventListener(NOTIFICATIONS_CHANGED, reload);
        return () => {
            window.removeEventListener('focus', reload);
            window.removeEventListener(NOTIFICATIONS_CHANGED, reload);
        };
    }, [reload]);

    return (
        <Link
            to="/notifications"
            aria-label={unread > 0 ? t('Thông báo, {{count}} chưa đọc', { count: unread }) : t('Thông báo')}
            className={cx('relative flex size-11 shrink-0 items-center justify-center rounded-control focus-ring hover:bg-sunken', className)}
        >
            <Bell className="size-5" aria-hidden="true" />
            {unread > 0 && (
                <span aria-hidden="true" className="tnum absolute right-0.5 top-0.5 min-w-4 rounded-pill bg-ember px-1 text-center text-[11px] font-bold leading-4 text-on-ember">
                    {unread > 99 ? '99+' : unread}
                </span>
            )}
        </Link>
    );
};

export default NotificationBell;
