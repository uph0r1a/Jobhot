import i18n from '../../i18n';
import SkipLink from '../ui/SkipLink';
import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { englishEnabled, setLanguage } from '../../i18n';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Menu, MessageSquare, X, ChevronDown, Bookmark, FileText, UserRound, LayoutDashboard, LogOut, type LucideIcon } from 'lucide-react';
import Logo from '../ui/Logo';
import Button from '../ui/Button';
import Avatar from '../ui/Avatar';
import { signOut, useSession, type Session } from '../../lib/auth';
import { cx } from '../../lib/format';
import { canOpen, type RoutePath } from '../../routes/manifest';
import type { Role } from '../../types/api';

// Only signed-in people have notifications, so visitors do not download it (the first download is budgeted: NEW-220).
const NotificationBell = lazy<ComponentType<{ className?: string }>>(() => import('./NotificationBell').catch(() => ({ default: () => null })));

const NAV: Array<{ to: RoutePath; label: string }> = [
    {
        to: '/jobs',
        get label() {
            return i18n.t('Việc làm');
        },
    },
    {
        to: '/companies',
        get label() {
            return i18n.t('Công ty');
        },
    },
    {
        to: '/about',
        get label() {
            return i18n.t('Về JobHot');
        },
    },
];

const navClass = ({ isActive }: { isActive: boolean }): string =>
    cx(
        'flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-md text-[15px] font-semibold text-ink underline-offset-[10px] decoration-2 decoration-ember focus-ring hover:underline',
        isActive && 'underline',
    );

const menuItem = 'flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-[15px] font-semibold text-ink hover:bg-sunken focus-ring';

// The same links in the desktop account menu and the phone menu: the tab bar is hidden on some pages and has no place for messages.
const ACCOUNT_LINKS: Array<{ to: RoutePath; label: string; icon: LucideIcon }> = [
    {
        to: '/overview',
        get label() {
            return i18n.t('Tổng quan');
        },
        icon: LayoutDashboard,
    },
    {
        to: '/account',
        get label() {
            return i18n.t('Hồ sơ của tôi');
        },
        icon: UserRound,
    },
    {
        to: '/saved',
        get label() {
            return i18n.t('Việc làm đã lưu');
        },
        icon: Bookmark,
    },
    {
        to: '/applications',
        get label() {
            return i18n.t('Đơn ứng tuyển');
        },
        icon: FileText,
    },
    {
        to: '/employer',
        get label() {
            return i18n.t('Bảng điều khiển');
        },
        icon: LayoutDashboard,
    },
    {
        to: '/admin',
        get label() {
            return i18n.t('Bảng điều khiển');
        },
        icon: LayoutDashboard,
    },
    {
        to: '/messages',
        get label() {
            return i18n.t('Tin nhắn');
        },
        icon: MessageSquare,
    },
    {
        to: '/settings',
        get label() {
            return i18n.t('Cài đặt tài khoản');
        },
        icon: UserRound,
    },
];

const AccountLinks = ({ role }: { role: Role | null }) => {
    const { t } = useTranslation();

    return ACCOUNT_LINKS.filter(({ to }) => canOpen(to, role)).map(({ to, label, icon: Icon }) => (
        <Link key={to} to={to} className={menuItem}>
            <Icon className="size-5" aria-hidden="true" />
            {t(label)}
        </Link>
    ));
};

const LanguageSwitch = ({ className }: { className?: string }) => {
    const { i18n } = useTranslation();
    const next = i18n.language === 'vi' ? 'en' : 'vi';

    return (
        <button type="button" lang={next} onClick={() => void setLanguage(next)} className={cx(menuItem, className)}>
            {next === 'en' ? 'English' : i18n.t('Tiếng Việt')}
        </button>
    );
};

const AccountMenu = ({ session, onLogout }: { session: Session; onLogout: () => void }) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    const displayName = session.name || i18n.t('Tài khoản');

    useEffect(() => {
        setOpen(false);
    }, [pathname]);

    useEffect(() => {
        if (!open) return undefined;
        const onPointerDown = (event: MouseEvent) => {
            if (ref.current && event.target instanceof Node && !ref.current.contains(event.target)) setOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    return (
        <div className="relative" ref={ref}>
            <button
                type="button"
                aria-expanded={open}
                aria-controls="account-menu"
                onClick={() => setOpen((value) => !value)}
                className="flex h-11 items-center gap-2.5 rounded-control border-[1.5px] border-ink pl-1.5 pr-3 focus-ring hover:bg-sunken"
            >
                <Avatar name={displayName} src={session.avatar} size="sm" />
                {/* Read out at every width, but drawn only from 1024 px: on a tablet the name would squeeze the links beside the bell. */}
                <span className="max-w-32 truncate text-sm font-semibold max-lg:sr-only">{displayName}</span>
                <ChevronDown className={cx('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
            </button>

            {open && (
                <div id="account-menu" className="animate-pop absolute right-0 top-full mt-2 z-50 w-72 rounded-card border border-line bg-surface p-2 shadow-(--shadow-menu)">
                    <div className="border-b border-line px-3 pb-3 pt-2">
                        <p className="truncate text-[15px] font-bold">{displayName}</p>
                        {session.email && <p className="truncate text-[13px] text-muted">{session.email}</p>}
                    </div>
                    <div className="flex flex-col gap-0.5 pt-2">
                        <AccountLinks role={session.role} />
                        <button type="button" onClick={onLogout} className={cx(menuItem, 'text-danger')}>
                            <LogOut className="size-5" aria-hidden="true" />
                            {t('Đăng xuất')}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

const SiteHeader = () => {
    const { t } = useTranslation();
    const session = useSession();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const [mobileOpen, setMobileOpen] = useState(false);

    const toggleRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        setMobileOpen(false);
    }, [pathname]);

    useEffect(() => {
        if (!mobileOpen) return undefined;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            setMobileOpen(false);
            toggleRef.current?.focus();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [mobileOpen]);

    const handleLogout = () => {
        signOut();
        void navigate('/');
    };

    return (
        // Above the tab bar while the phone menu is open, or its lower links would be under the bar on a short screen.
        <div className={cx('sticky top-0 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] md:px-0 md:pt-[max(1rem,env(safe-area-inset-top))]', mobileOpen ? 'z-50' : 'z-40')}>
            <SkipLink />

            <div className="mx-auto w-full max-w-wide md:px-12">
                <header className="glass relative rounded-[20px]">
                    {/* 62 px plus the 1 px glass border above and below: the bar is 64 px (NEW-58). */}
                    <div className="flex h-[62px] items-center gap-8 px-4 md:px-6">
                        <Logo />

                        <nav aria-label={i18n.t('Điều hướng chính')} className="hidden flex-1 items-center gap-7 md:flex">
                            {NAV.map(({ to, label }) => (
                                <NavLink key={to} to={to} className={navClass}>
                                    {t(label)}
                                </NavLink>
                            ))}
                        </nav>

                        {session.isLoggedIn && (
                            <Suspense fallback={null}>
                                <NotificationBell className="ml-auto md:-mr-5" />
                            </Suspense>
                        )}

                        <div className="ml-auto hidden items-center gap-3 md:flex">
                            {englishEnabled && <LanguageSwitch className="w-auto" />}
                            {session.isLoggedIn ? (
                                <AccountMenu session={session} onLogout={handleLogout} />
                            ) : (
                                <>
                                    <Button as={Link} to="/login" variant="secondary" size="sm" className="h-11 rounded-xl">
                                        {t('Đăng nhập')}
                                    </Button>
                                    <Button as={Link} to="/register" className="h-11">
                                        {t('Đăng ký')}
                                    </Button>
                                </>
                            )}
                        </div>

                        <button
                            ref={toggleRef}
                            type="button"
                            aria-label={mobileOpen ? i18n.t('Đóng menu') : i18n.t('Mở menu')}
                            aria-expanded={mobileOpen}
                            aria-controls="mobile-menu"
                            onClick={() => setMobileOpen((value) => !value)}
                            className={cx('flex size-11 items-center justify-center rounded-control focus-ring hover:bg-sunken md:hidden', session.isLoggedIn ? '-ml-6' : 'ml-auto')}
                        >
                            {mobileOpen ? <X className="size-6" aria-hidden="true" /> : <Menu className="size-6" aria-hidden="true" />}
                        </button>
                    </div>

                    {mobileOpen && (
                        <div id="mobile-menu" className="max-h-[calc(100dvh-7rem)] overflow-y-auto border-t border-line px-4 pb-4 pt-2 md:hidden">
                            <nav aria-label={i18n.t('Điều hướng chính (di động)')} className="flex flex-col">
                                {NAV.map(({ to, label }) => (
                                    <NavLink key={to} to={to} className={({ isActive }) => cx(menuItem, isActive && 'bg-sunken')}>
                                        {t(label)}
                                    </NavLink>
                                ))}
                            </nav>
                            <div className="mt-2 flex flex-col gap-2 border-t border-line pt-3">
                                {englishEnabled && <LanguageSwitch />}
                                {session.isLoggedIn ? (
                                    <>
                                        <AccountLinks role={session.role} />
                                        <button type="button" onClick={handleLogout} className={cx(menuItem, 'text-danger')}>
                                            <LogOut className="size-5" aria-hidden="true" />
                                            {t('Đăng xuất')}
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <Button as={Link} to="/login" variant="secondary" size="lg" block>
                                            {t('Đăng nhập')}
                                        </Button>
                                        <Button as={Link} to="/register" size="lg" block>
                                            {t('Đăng ký')}
                                        </Button>
                                    </>
                                )}
                            </div>
                        </div>
                    )}
                </header>
            </div>
        </div>
    );
};

export default SiteHeader;
