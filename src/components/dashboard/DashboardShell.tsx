import i18n from '../../i18n';
import ThemeSwitch from '../layout/ThemeSwitch';
import SkipLink from '../ui/SkipLink';
import { useState, type ReactNode } from 'react';
import { Ellipsis, LogOut, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import Logo from '../ui/Logo';
import Avatar from '../ui/Avatar';
import Chip from '../ui/Chip';
import Dialog from '../ui/Dialog';
import { cx } from '../../lib/format';
import NotificationBell from '../layout/NotificationBell';

/**
 * The app layout of the employer and admin portals (UI-06): flat, solid, glass-free (direction.md §6).
 *   - from 1024 px: a fixed 16 rem sidebar, the page header and a content area that scrolls on its own (the frame is one screen high: `h-dvh`);
 *   - below 1024 px: a sticky top bar (logo, sign out) that clears the status bar, and a bottom navigation fixed to the screen edge that clears the home
 *     indicator. Up to 5 sections are all in the bar; with more, the first 4 and a "Khác" button that opens a bottom sheet with the rest.
 * Tabs are plain buttons with aria-current; the page owns which tab is open.
 */
export interface DashboardTab<Id extends string = string> {
    id: Id;
    label: string;
    /** A shorter label for the bottom navigation, where a tab is about a fifth of a 360 px screen. */
    shortLabel?: string;
    icon: LucideIcon;
}

/** The bottom bar holds this many buttons at most (a section each, or three sections and "Khác"). */
export const BOTTOM_NAV_SLOTS = 5;

interface DashboardShellProps<Id extends string> {
    portal: string;
    tabs: DashboardTab<Id>[];
    activeTab: Id;
    onTab: (id: Id) => void;
    chips?: string[];
    userName: string;
    userSub: string;
    avatar?: string | null;
    onLogout: () => void;
    children: ReactNode;
}

const bottomButton = 'flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-control px-1 text-[11px] focus-ring';

const BottomNavIcon = ({ icon: Icon, active }: { icon: LucideIcon; active: boolean }) => (
    <span className={cx('flex h-8 w-14 items-center justify-center rounded-pill', active && 'bg-ink text-cream')}>
        <Icon className="size-5" aria-hidden="true" />
    </span>
);

const DashboardShell = <Id extends string>({ portal, tabs, activeTab, onTab, chips = [], userName, userSub, avatar, onLogout, children }: DashboardShellProps<Id>) => {
    const [moreOpen, setMoreOpen] = useState(false);
    const active = tabs.find((tab) => tab.id === activeTab);
    const overflow = tabs.length > BOTTOM_NAV_SLOTS;
    const bottomTabs = overflow ? tabs.slice(0, BOTTOM_NAV_SLOTS - 1) : tabs;
    const moreTabs = overflow ? tabs.slice(BOTTOM_NAV_SLOTS - 1) : [];
    const moreActive = moreTabs.some((tab) => tab.id === activeTab);

    return (
        <div className="flex min-h-dvh flex-col bg-cream lg:h-dvh lg:flex-row lg:overflow-hidden">
            <SkipLink />
            <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-surface lg:flex">
                <div className="border-b border-line px-5 py-5">
                    <Logo />
                    <p className="mt-1 text-xs text-muted">{portal}</p>
                </div>

                <nav aria-label={portal} className="flex-1 space-y-1 overflow-y-auto p-3">
                    {tabs.map(({ id, label, icon: Icon }) => (
                        <button key={id} type="button" aria-current={activeTab === id ? 'page' : undefined} onClick={() => onTab(id)} className={cx('flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-sm font-semibold focus-ring', activeTab === id ? 'bg-ink text-cream' : 'text-ink hover:bg-sunken')}>
                            <Icon className="size-5" aria-hidden="true" />{label}
                        </button>
                    ))}
                </nav>

                <div className="border-t border-line p-3">
                    <div className="flex items-center gap-3 px-2 py-2">
                        <Avatar name={userName} src={avatar} />
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold">{userName}</p>
                            <p className="truncate text-xs text-muted">{userSub}</p>
                        </div>
                    </div>
                    <button type="button" onClick={onLogout} className="mt-1 flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-sm font-semibold text-danger hover:bg-danger-soft focus-ring">
                        <LogOut className="size-5" aria-hidden="true" />{i18n.t('Đăng xuất')}
                    </button>
                </div>
            </aside>

            <div className="flex min-w-0 flex-1 flex-col lg:overflow-hidden">
                <header className="sticky top-0 z-30 border-b border-line bg-surface pt-safe lg:static">
                    <div className="flex items-center justify-between gap-3 px-page py-3 lg:hidden">
                        <Logo textClassName="text-xl" />
                        <NotificationBell className="ml-auto" />
                        <button type="button" onClick={onLogout} aria-label={i18n.t('Đăng xuất')} className="flex size-11 items-center justify-center rounded-control text-danger hover:bg-danger-soft focus-ring"><LogOut className="size-5" aria-hidden="true" /></button>
                    </div>

                    {/* The heading of the page on a phone, where the visible one below is hidden (UI-16: every page has an h1). */}
                    <h1 className="sr-only lg:hidden">{active?.label}</h1>
                    <div className="hidden items-center justify-between gap-4 px-6 py-4 lg:flex">
                        <div>
                            <p className="text-xs text-muted">{portal}</p>
                            <h1 className="mt-0.5 font-sans text-xl tracking-normal">{active?.label}</h1>
                        </div>
                        <div className="flex items-center gap-2">
                            {chips.map((chip) => <Chip key={chip} tone="sunken">{chip}</Chip>)}
                            <NotificationBell />
                            <Link to="/" className="ml-2 rounded-md text-sm font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">{i18n.t('Xem trang chủ')}</Link>
                        </div>
                    </div>
                </header>

                <main id="main" className="flex-1 overflow-y-auto p-4 sm:p-6">
                    {children}
                    <ThemeSwitch className="ml-auto mt-6 w-fit text-ink" />
                    {/* The room the fixed bottom navigation takes, so the last card is not under it. */}
                    <div aria-hidden="true" className="h-[calc(4.5rem+env(safe-area-inset-bottom))] lg:hidden" />
                </main>
            </div>

            <nav aria-label={i18n.t('{{portal}} (điện thoại)', { portal })} className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-safe lg:hidden">
                <ul className="grid auto-cols-fr grid-flow-col px-1 pt-1">
                    {bottomTabs.map(({ id, label, shortLabel, icon }) => (
                        <li key={id}>
                            <button type="button" aria-current={activeTab === id ? 'page' : undefined} onClick={() => onTab(id)} className={cx(bottomButton, activeTab === id ? 'font-bold text-ink' : 'font-semibold text-muted')}>
                                <BottomNavIcon icon={icon} active={activeTab === id} />
                                <span className="w-full truncate text-center">{shortLabel ?? label}</span>
                            </button>
                        </li>
                    ))}
                    {overflow && (
                        <li>
                            <button type="button" aria-haspopup="dialog" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)} className={cx(bottomButton, moreActive ? 'font-bold text-ink' : 'font-semibold text-muted')}>
                                <BottomNavIcon icon={Ellipsis} active={moreActive} />
                                {i18n.t('Khác')}
                            </button>
                        </li>
                    )}
                </ul>
            </nav>

            {moreOpen && (
                <Dialog variant="sheet" size="sm" title={i18n.t('Các mục khác')} onClose={() => setMoreOpen(false)}>
                    <ul className="space-y-1">
                        {moreTabs.map(({ id, label, icon: Icon }) => (
                            <li key={id}>
                                <button type="button" aria-current={activeTab === id ? 'page' : undefined} onClick={() => { setMoreOpen(false); onTab(id); }} className={cx('flex min-h-12 w-full items-center gap-3 rounded-control px-3 text-left text-[15px] font-semibold focus-ring', activeTab === id ? 'bg-ink text-cream' : 'text-ink hover:bg-sunken')}>
                                    <Icon className="size-5" aria-hidden="true" />{label}
                                </button>
                            </li>
                        ))}
                    </ul>
                </Dialog>
            )}
        </div>
    );
};

export default DashboardShell;
