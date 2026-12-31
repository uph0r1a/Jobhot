import i18n from '../../i18n';
import { Link, useLocation } from 'react-router-dom';
import { Briefcase, Bookmark, FileText, UserRound, type LucideIcon } from 'lucide-react';
import { cx } from '../../lib/format';
import type { RoutePath } from '../../routes/manifest';

interface NavItem {
    to: RoutePath;
    label: string;
    icon: LucideIcon;
    isActive: (path: string) => boolean;
}

const ITEMS: NavItem[] = [
    { to: '/jobs', get label() {
        return i18n.t('Việc làm');
    }, icon: Briefcase, isActive: (path) => path === '/' || path.startsWith('/jobs') || path.startsWith('/companies') },
    { to: '/saved', get label() {
        return i18n.t('Đã lưu');
    }, icon: Bookmark, isActive: (path) => path.startsWith('/saved') },
    { to: '/applications', get label() {
        return i18n.t('Đơn của tôi');
    }, icon: FileText, isActive: (path) => path.startsWith('/applications') },
    { to: '/overview', get label() {
        return i18n.t('Tài khoản');
    }, icon: UserRound, isActive: (path) => path.startsWith('/overview') || path.startsWith('/account') },
];

/** Floating glass bottom navigation for phones (direction.md §7 allows glass on this chrome). */
const MobileNav = () => {
    const { pathname } = useLocation();

    return (
        <nav aria-label={i18n.t('Điều hướng nhanh')} className="glass fixed inset-x-3 bottom-3 z-40 rounded-[24px] px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 md:hidden">
            <ul className="grid grid-cols-4">
                {ITEMS.map(({ to, label, icon: Icon, isActive }) => {
                    const active = isActive(pathname);

                    return (
                        <li key={to}>
                            <Link to={to} aria-current={active ? 'page' : undefined} className={cx('flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] focus-ring', active ? 'font-bold text-ink' : 'font-semibold text-muted')}>
                                <span className={cx('flex h-8 w-14 items-center justify-center rounded-pill', active && 'bg-ember text-on-ember')}>
                                    <Icon className="size-5" aria-hidden="true" />
                                </span>
                                {label}
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
};

export default MobileNav;
