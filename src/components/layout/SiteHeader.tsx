import SkipLink from '../ui/SkipLink';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Menu, MessageSquare, X, ChevronDown, Bookmark, FileText, UserRound, LayoutDashboard, LogOut } from 'lucide-react';
import Logo from '../ui/Logo';
import Button from '../ui/Button';
import Avatar from '../ui/Avatar';
import { homePathFor, signOut, useSession, type Session } from '../../lib/auth';
import { cx } from '../../lib/format';

const NAV = [
    { to: '/jobs', label: 'Việc làm' },
    { to: '/companies', label: 'Công ty' },
    { to: '/about', label: 'Về JobHot' },
];

const navClass = ({ isActive }: { isActive: boolean }): string =>
    cx('rounded-md py-1 text-[15px] font-semibold text-ink underline-offset-[10px] decoration-2 decoration-ember focus-ring hover:underline', isActive && 'underline');

const menuItem = 'flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-[15px] font-semibold text-ink hover:bg-sunken focus-ring';

const AccountMenu = ({ session, onLogout }: { session: Session; onLogout: () => void }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    const displayName = session.name || 'Tài khoản';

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
                <span className="max-w-32 truncate text-sm font-semibold">{displayName}</span>
                <ChevronDown className={cx('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
            </button>

            {open && (
                <div id="account-menu" className="animate-pop absolute right-0 top-full mt-2 z-50 w-72 rounded-card border border-line bg-surface p-2 shadow-(--shadow-menu)">
                    <div className="border-b border-line px-3 pb-3 pt-2">
                        <p className="truncate text-[15px] font-bold">{displayName}</p>
                        {session.email && <p className="truncate text-[13px] text-muted">{session.email}</p>}
                    </div>
                    <div className="flex flex-col gap-0.5 pt-2">
                        {session.role === 'user' ? (
                            <>
                                <Link to="/account" className={menuItem}>
                                    <UserRound className="size-5" aria-hidden="true" />
                                    Hồ sơ của tôi
                                </Link>
                                <Link to="/saved" className={menuItem}>
                                    <Bookmark className="size-5" aria-hidden="true" />
                                    Việc làm đã lưu
                                </Link>
                                <Link to="/applications" className={menuItem}>
                                    <FileText className="size-5" aria-hidden="true" />
                                    Đơn ứng tuyển
                                </Link>
                            </>
                        ) : (
                            <Link to={homePathFor(session.role)} className={menuItem}>
                                <LayoutDashboard className="size-5" aria-hidden="true" />
                                Bảng điều khiển
                            </Link>
                        )}
                        {session.role !== 'admin' && (
                            <Link to="/messages" className={menuItem}>
                                <MessageSquare className="size-5" aria-hidden="true" />
                                Tin nhắn
                            </Link>
                        )}
                        <button type="button" onClick={onLogout} className={cx(menuItem, 'text-danger')}>
                            <LogOut className="size-5" aria-hidden="true" />
                            Đăng xuất
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

const SiteHeader = () => {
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
        <div className="sticky top-0 z-40 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] md:px-0 md:pt-[max(1rem,env(safe-area-inset-top))]">
            <SkipLink />

            <div className="mx-auto w-full max-w-wide md:px-12">
                <header className="glass relative rounded-[20px]">
                    <div className="flex h-16 items-center gap-8 px-4 md:px-6">
                        <Logo />

                        <nav aria-label="Điều hướng chính" className="hidden flex-1 items-center gap-7 md:flex">
                            {NAV.map(({ to, label }) => (
                                <NavLink key={to} to={to} className={navClass}>
                                    {label}
                                </NavLink>
                            ))}
                        </nav>

                        <div className="ml-auto hidden items-center gap-3 md:flex">
                            {session.isLoggedIn ? (
                                <AccountMenu session={session} onLogout={handleLogout} />
                            ) : (
                                <>
                                    <Button as={Link} to="/login" variant="outline" size="sm" className="h-11 rounded-xl">
                                        Đăng nhập
                                    </Button>
                                    <Button as={Link} to="/register" className="h-11">
                                        Đăng ký
                                    </Button>
                                </>
                            )}
                        </div>

                        <button
                            ref={toggleRef}
                            type="button"
                            aria-label={mobileOpen ? 'Đóng menu' : 'Mở menu'}
                            aria-expanded={mobileOpen}
                            aria-controls="mobile-menu"
                            onClick={() => setMobileOpen((value) => !value)}
                            className="ml-auto flex size-11 items-center justify-center rounded-control focus-ring hover:bg-sunken md:hidden"
                        >
                            {mobileOpen ? <X className="size-6" aria-hidden="true" /> : <Menu className="size-6" aria-hidden="true" />}
                        </button>
                    </div>

                    {mobileOpen && (
                        <div id="mobile-menu" className="border-t border-line px-4 pb-4 pt-2 md:hidden">
                            <nav aria-label="Điều hướng chính (di động)" className="flex flex-col">
                                {NAV.map(({ to, label }) => (
                                    <NavLink key={to} to={to} className={({ isActive }) => cx(menuItem, isActive && 'bg-sunken')}>
                                        {label}
                                    </NavLink>
                                ))}
                            </nav>
                            <div className="mt-2 flex flex-col gap-2 border-t border-line pt-3">
                                {session.isLoggedIn ? (
                                    <>
                                        {session.role !== 'user' && (
                                            <Link to={homePathFor(session.role)} className={menuItem}>
                                                <LayoutDashboard className="size-5" aria-hidden="true" />
                                                Bảng điều khiển
                                            </Link>
                                        )}
                                        <button type="button" onClick={handleLogout} className={cx(menuItem, 'text-danger')}>
                                            <LogOut className="size-5" aria-hidden="true" />
                                            Đăng xuất
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <Button as={Link} to="/login" variant="outline" size="lg" block>
                                            Đăng nhập
                                        </Button>
                                        <Button as={Link} to="/register" size="lg" block>
                                            Đăng ký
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
